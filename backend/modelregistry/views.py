import copy
import importlib.util
from collections.abc import Sequence

import httpx
from django.conf import settings
from django.db import transaction
from django.db.models import Count, F, Q
from django.http import HttpResponse, HttpResponseRedirect
from django_filters.rest_framework import DjangoFilterBackend
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import (
    OpenApiExample,
    OpenApiParameter,
    extend_schema,
    extend_schema_view,
)
from fair.stac.validators import is_trainable
from rest_framework import filters, mixins, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import AuthenticationFailed, NotFound, ValidationError
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from accounts.permissions import (
    IsAdmin,
    IsOwnerOrAdmin,
    PublishedReadOrAuthenticatedWrite,
    is_admin,
)
from modelregistry.usage import annotate_usage
from shared.enums import Visibility
from shared.exceptions import ResourceInUseException
from shared.integrations.stac import (
    BASE_MODELS_COLLECTION,
    DATASETS_COLLECTION,
    DOWNLOADABLE_STAC_ASSETS,
    FAIR_CATEGORY_PROPERTY,
    FAIR_PINNED_PROPERTY,
    FAIR_PREVIEW_PROPERTY,
    LOCAL_MODELS_COLLECTION,
    apply_item_patch,
    get_cached_item,
    get_item,
    patch_item,
)
from shared.stac_expand import StacExpandMixin
from shared.stars import annotate_stars
from shared.throttles import FileRateThrottle

from .deletion import delete_base_model, release_base_model_service
from .models import BaseModel, Category, LocalModel
from .serializers import (
    BaseModelRegisterSerializer,
    BaseModelSerializer,
    CategorySerializer,
    LocalModelSerializer,
    ModelMetadataSerializer,
    ModelPinSerializer,
    PredictionRunSerializer,
    StacPropertiesPatchSerializer,
)
from .tasks import register_base_model

_STAC_FETCH_TIMEOUT_S = 30


def _derive_preview_props(collection: str, item_id: str, properties: dict) -> dict:
    """Reverse-geocode place/country from the preview center via fair-py-ops so
    the location props stay consistent with how registration derives them."""
    from fair.stac.location import derive_location_props
    from shapely.geometry import shape

    geometry = get_cached_item(collection, item_id).get("geometry")
    if not geometry:
        return {}
    return derive_location_props(properties, list(shape(geometry).bounds))


def _updated_preview(collection: str, item_id: str, data: dict) -> dict:
    """The item's `fair:preview` with the supplied imagery and location applied; a new
    location also replaces the place, so the preview stays one consistent record."""
    from fair.stac.location import place_from_center

    preview = get_item(collection, item_id).properties.get(FAIR_PREVIEW_PROPERTY)
    if preview is None:
        raise ValidationError(
            f"Model has no {FAIR_PREVIEW_PROPERTY} to update; set it with the metadata action."
        )
    preview = copy.deepcopy(preview)
    if imagery := data.get("preview_imagery"):
        preview["imagery"] = {"url": imagery, "type": "tms"}
    if location := data.get("preview_location"):
        lon, lat = location["coordinates"]
        preview["center"] = [lon, lat]
        preview["place"] = place_from_center(lon, lat)
        preview.pop("bbox", None)
    return preview


@transaction.atomic
def _apply_pin(model, collection: str, data: dict) -> None:
    """Flip the DB flag, then mirror it (plus optional preview imagery and location) onto
    the model's STAC item when the model has been published."""
    type(model).objects.select_for_update().get(pk=model.pk)
    properties: dict = {FAIR_PINNED_PROPERTY: data["is_pinned"]}
    if model.stac_item_id and (data.get("preview_imagery") or data.get("preview_location")):
        properties[FAIR_PREVIEW_PROPERTY] = _updated_preview(collection, model.stac_item_id, data)
    model.is_pinned = data["is_pinned"]
    model.save(update_fields=["is_pinned", "last_modified"])
    if not model.stac_item_id:
        return
    if data.get("preview_location"):
        properties.update(_derive_preview_props(collection, model.stac_item_id, properties))
    _merge_validate_write(collection, model.stac_item_id, properties)


def _validate_merge(
    collection: str,
    item_id: str,
    properties: dict,
    stac_extensions: Sequence[str] = (),
    assets: dict[str, dict] | None = None,
) -> None:
    """Shallow-merge `properties` and `assets` onto a copy of the item and validate it
    against the fAIr schema, raising `ValidationError` without writing."""
    from fair.stac.validators import validate_item

    item = get_item(collection, item_id)
    try:
        apply_item_patch(item, properties, assets=assets, stac_extensions=stac_extensions)
    except ValueError as exc:
        raise ValidationError({"assets": [str(exc)]}) from exc
    if errors := validate_item(item):
        raise ValidationError({"stac": errors})


def _merge_validate_write(
    collection: str,
    item_id: str,
    properties: dict,
    stac_extensions: Sequence[str] = (),
    assets: dict[str, dict] | None = None,
) -> None:
    """The single read-validate-write path, so a metadata edit or an arbitrary patch can
    never leave the item invalid."""
    _validate_merge(collection, item_id, properties, stac_extensions, assets)
    patch_item(collection, item_id, properties, assets=assets, stac_extensions=stac_extensions)


def _metadata_properties(data: dict) -> dict:
    properties: dict = {}
    if data.get("title"):
        properties["title"] = data["title"]
    if data.get("description"):
        properties["description"] = data["description"]
    if data.get("fair_preview") is not None:
        properties[FAIR_PREVIEW_PROPERTY] = data["fair_preview"]
    return properties


def _apply_metadata(collection: str, item_id: str, data: dict) -> None:
    """Write the supplied title/description/fair:preview fields onto the item."""
    _merge_validate_write(collection, item_id, _metadata_properties(data))


def _no_stac_version(verb: str) -> Response:
    return Response(
        {"detail": f"The model has no STAC item to {verb}."},
        status=status.HTTP_409_CONFLICT,
    )


class PredictionRunView(APIView):
    """Counts try-now runs, which go straight to the model service and leave no prediction row."""

    permission_classes = [AllowAny]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "model_run"

    @extend_schema(
        request=PredictionRunSerializer,
        responses={204: None, 404: OpenApiTypes.OBJECT},
        description="Count one try-now run of the model with this STAC item id.",
        examples=[OpenApiExample("Run", value={"stac_id": "dinov3s-buildings"}, request_only=True)],
    )
    def post(self, request) -> Response:
        payload = PredictionRunSerializer(data=request.data)
        payload.is_valid(raise_exception=True)
        user = request.user
        for model in (LocalModel, BaseModel):
            rows = model.objects.filter(stac_item_id=payload.validated_data["stac_id"])
            if not (user.is_authenticated and is_admin(user)):
                visible = Q(visibility=Visibility.PUBLIC, status=model.Status.ACTIVE)
                rows = rows.filter(visible | Q(user=user) if user.is_authenticated else visible)
            if rows.update(prediction_runs=F("prediction_runs") + 1):
                return Response(status=status.HTTP_204_NO_CONTENT)
        raise NotFound("No model you can see has this STAC item id.")


class ModelMetadataMixin:
    """Actions that edit a published model's STAC item, re-validated before writing."""

    stac_collection: str = ""

    @extend_schema(
        request=ModelMetadataSerializer,
        responses={200: OpenApiTypes.OBJECT, 409: OpenApiTypes.OBJECT},
        examples=[
            OpenApiExample(
                "Edit title and preview",
                value={
                    "title": "Buildings, Freetown",
                    "description": "Updated description.",
                    "fair_preview": {
                        "center": [-13.23723, 8.47532],
                        "zoom": {"recommended": 19},
                        "imagery": {"url": "https://tiles.example/{z}/{x}/{y}", "type": "tms"},
                    },
                },
                request_only=True,
            )
        ],
    )
    @action(detail=True, methods=["patch"], url_path="metadata")
    def metadata(self, request, pk: int | None = None) -> Response:
        model = self.get_object()
        if not model.stac_item_id:
            return _no_stac_version("edit")
        serializer = ModelMetadataSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        _apply_metadata(self.stac_collection, model.stac_item_id, serializer.validated_data)
        return Response(self.get_serializer(model).data)

    @extend_schema(
        request=StacPropertiesPatchSerializer,
        responses={200: OpenApiTypes.OBJECT, 409: OpenApiTypes.OBJECT},
        examples=[
            OpenApiExample(
                "Sync the description",
                value={
                    "properties": {
                        "description": "Synced from the updated model card.",
                    }
                },
                request_only=True,
            ),
            OpenApiExample(
                "Declare prediction variables",
                value={
                    "properties": {
                        "cube:variables": {
                            "class": {"dimensions": ["features"], "type": "data", "values": [1]}
                        }
                    },
                    "stac_extensions": [
                        "https://stac-extensions.github.io/datacube/v2.3.0/schema.json"
                    ],
                },
                request_only=True,
            ),
            OpenApiExample(
                "Point the model asset at its ONNX export",
                value={
                    "assets": {
                        "model": {
                            "href": "https://example.com/model.onnx",
                            "type": "application/octet-stream; framework=onnx",
                            "roles": ["mlm:model", "mlm:compiled"],
                            "mlm:artifact_type": "onnx",
                        },
                        "checkpoint": {
                            "href": "https://example.com/model.ckpt",
                            "type": "application/octet-stream; framework=pytorch",
                            "roles": ["mlm:model", "mlm:weights"],
                            "mlm:artifact_type": "torch.save",
                        },
                    }
                },
                request_only=True,
            ),
        ],
    )
    @action(detail=True, methods=["patch"], url_path="stac")
    def stac_properties(self, request, pk: int | None = None) -> Response:
        """Admin patch of STAC item properties and assets (shallow merge, re-validated)."""
        model = self.get_object()
        if not model.stac_item_id:
            return _no_stac_version("patch")
        serializer = StacPropertiesPatchSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        _merge_validate_write(
            self.stac_collection,
            model.stac_item_id,
            serializer.validated_data.get("properties", {}),
            stac_extensions=serializer.validated_data["stac_extensions"],
            assets=serializer.validated_data.get("assets"),
        )
        return Response(self.get_serializer(model).data)


def _pipeline_error(stac_item: dict) -> str | None:
    assets = stac_item.get("assets") or {}
    source = assets.get("source-code") or {}
    module, _, function = str(source.get("mlm:entrypoint") or "").partition(":")
    if (
        function == "predict"
        and module
        and not module.startswith("models.")
        and not is_trainable(assets)
    ):
        return None
    if not module.startswith("models.") or not function:
        return (
            "source-code mlm:entrypoint must be 'models.<model>.pipeline:<function>', "
            "or '<module>:predict' for a model without mlm:training."
        )
    try:
        bundled = importlib.util.find_spec(module) is not None
    except ModuleNotFoundError:
        bundled = False
    if not bundled:
        return (
            f"Pipeline module '{module}' is not in this backend image. "
            "Release fair-py-ops with the model, then the backend."
        )
    return None


def resolve_stac_item(data: dict) -> dict:
    category = data.get("category") or Category.objects.get(slug="other")
    stac_item = data.get("stac_item") or _fetch_stac_item(data["stac_item_url"])
    if error := _pipeline_error(stac_item):
        raise ValidationError({"stac_item": error})
    name = stac_item.get("properties", {}).get("mlm:name")
    if name and LocalModel.objects.filter(name__iexact=name).exists():
        raise ValidationError(
            {"stac_item": f"'{name}' is a local model name; choose another mlm:name."}
        )
    if inference_endpoint := data.get("inference_endpoint"):
        stac_item.setdefault("assets", {})["mlm:inference-endpoint"] = {
            "href": inference_endpoint,
            "type": "application/json",
            "roles": ["mlm:inference-endpoint"],
        }
    stac_item.setdefault("properties", {})[FAIR_CATEGORY_PROPERTY] = category.slug
    return stac_item


def start_registration(stac_item: dict, user) -> BaseModel:
    category = Category.objects.get(slug=stac_item["properties"][FAIR_CATEGORY_PROPERTY])
    base_model, created = BaseModel.objects.get_or_create(
        name=stac_item["properties"]["mlm:name"],
        defaults={"user": user, "category": category, "status": BaseModel.Status.REGISTERING},
    )
    if not created:
        base_model.category = category
        base_model.status = BaseModel.Status.REGISTERING
        base_model.error = ""
        base_model.save(update_fields=["category", "status", "error", "last_modified"])
    register_base_model.enqueue(base_model_id=base_model.id, stac_item=stac_item)
    return base_model


def _fetch_stac_item(url: str) -> dict:
    """Fetch and return the STAC item JSON at `url`.

    A URL is a convenience input: the item is fetched once here and stored
    inline, so the link itself is never persisted. A bad URL or a payload
    without ``properties['mlm:name']`` is a caller error surfaced as a 400.
    """
    try:
        response = httpx.get(url, timeout=_STAC_FETCH_TIMEOUT_S, follow_redirects=True)
        response.raise_for_status()
        item = response.json()
    except (httpx.HTTPError, ValueError) as exc:
        raise ValidationError({"stac_item_url": f"could not fetch STAC item: {exc}"}) from exc
    properties = item.get("properties") if isinstance(item, dict) else None
    name = properties.get("mlm:name") if isinstance(properties, dict) else None
    if not name:
        raise ValidationError(
            {"stac_item_url": "fetched STAC item is missing properties['mlm:name']."}
        )
    return item


@extend_schema_view(
    list=extend_schema(
        description="List local (finetuned) models. `?expand=stac` inlines each STAC item.",
        parameters=[
            OpenApiParameter(
                "published",
                str,
                enum=["true", "false", "all"],
                description="true (default): has a STAC version; false: own drafts; all: both.",
            )
        ],
    ),
    retrieve=extend_schema(
        description="Retrieve one local model by id. `?expand=stac` inlines the STAC item."
    ),
)
class LocalModelViewSet(StacExpandMixin, ModelMetadataMixin, viewsets.ReadOnlyModelViewSet):
    stac_collection = LOCAL_MODELS_COLLECTION
    queryset = LocalModel.objects.all()
    serializer_class = LocalModelSerializer
    permission_classes = [PublishedReadOrAuthenticatedWrite]
    filter_backends = [DjangoFilterBackend, filters.SearchFilter, filters.OrderingFilter]
    filterset_fields = [
        "status",
        "visibility",
        "category",
        "base_model",
        "is_pinned",
        "user",
        "stac_item_id",
        "runs__dataset",
    ]
    search_fields = ["name"]
    ordering_fields = ["created_at", "last_modified", "star_count", "total_runs"]

    def get_queryset(self):
        qs = (
            LocalModel.objects.select_related("base_model")
            .all()
            .annotate(run_count=Count("runs", distinct=True))
        )
        user = self.request.user
        public = Q(visibility=Visibility.PUBLIC, status=LocalModel.Status.ACTIVE) & ~Q(
            base_model__status=BaseModel.Status.ARCHIVED
        )
        visible = public & ~Q(stac_item_id="")
        if not (user and user.is_authenticated):
            qs = qs.filter(visible)
        elif not is_admin(user):
            qs = qs.filter(visible | Q(user=user))
        if self.action == "list":
            qs = self._filter_published(qs)
        return annotate_usage(annotate_stars(qs, self.request, key_field="name"))

    def _filter_published(self, qs):
        user = self.request.user
        has_version = ~Q(stac_item_id="")
        own_drafts = Q(stac_item_id="", user=user) if user.is_authenticated else Q(pk__in=[])
        choices = {"true": has_version, "false": own_drafts, "all": has_version | own_drafts}
        published = self.request.query_params.get("published", "true")
        if published not in choices:
            raise ValidationError({"published": ["Use true, false or all."]})
        return qs.filter(choices[published])

    def get_permissions(self):
        if self.action == "stac_properties":
            return [IsAuthenticated(), IsAdmin()]
        if self.action in {"publish", "unpublish", "metadata"}:
            return [IsAuthenticated(), IsOwnerOrAdmin()]
        return super().get_permissions()

    @extend_schema(request=None, responses={200: LocalModelSerializer, 409: OpenApiTypes.OBJECT})
    @action(detail=True, methods=["post"], url_path="publish")
    def publish(self, request, pk: int | None = None) -> Response:
        model = self.get_object()
        if not model.stac_item_id:
            return _no_stac_version("publish")
        model.visibility = Visibility.PUBLIC
        model.save(update_fields=["visibility", "last_modified"])
        return Response(self.get_serializer(model).data, status=status.HTTP_200_OK)

    @extend_schema(request=None, responses={200: LocalModelSerializer})
    @action(detail=True, methods=["post"], url_path="unpublish")
    def unpublish(self, request, pk: int | None = None) -> Response:
        model = self.get_object()
        model.visibility = Visibility.PRIVATE
        model.save(update_fields=["visibility", "last_modified"])
        return Response(self.get_serializer(model).data, status=status.HTTP_200_OK)


@extend_schema_view(
    list=extend_schema(
        description=(
            "List registered base models (family records). `?expand=stac` inlines each STAC item."
        )
    ),
    retrieve=extend_schema(
        description="Retrieve one base model by id. `?expand=stac` inlines the STAC item."
    ),
    destroy=extend_schema(
        description=(
            "Delete a base model with its STAC versions and inference service (admin only). "
            "409 while it is registering or local models are built on it."
        )
    ),
    create=extend_schema(
        description=(
            "Register a base model from an inline STAC item JSON or a URL to one "
            "(admin only). Supply exactly one of `stac_item` or `stac_item_url`. "
            "Validates and publishes the item to the base-models collection "
            "off-request; poll `status`."
        ),
        request=BaseModelRegisterSerializer,
        responses={202: BaseModelSerializer},
        examples=[
            OpenApiExample(
                "Inline STAC item",
                value={
                    "stac_item": {
                        "type": "Feature",
                        "id": "ramp-buildings",
                        "properties": {"mlm:name": "ramp-buildings"},
                        "assets": {},
                    },
                    "category": "buildings",
                },
                request_only=True,
            ),
            OpenApiExample(
                "Link to a STAC item",
                value={
                    "stac_item_url": "https://example.com/models/ramp-buildings.json",
                    "category": "buildings",
                },
                request_only=True,
            ),
            OpenApiExample(
                "With an inference endpoint",
                value={
                    "stac_item": {
                        "type": "Feature",
                        "id": "ramp-buildings",
                        "properties": {"mlm:name": "ramp-buildings"},
                        "assets": {},
                    },
                    "category": "buildings",
                    "inference_endpoint": "https://predict.example.com/ramp-buildings",
                },
                request_only=True,
            ),
        ],
    ),
)
class BaseModelViewSet(
    StacExpandMixin,
    ModelMetadataMixin,
    mixins.CreateModelMixin,
    mixins.ListModelMixin,
    mixins.RetrieveModelMixin,
    mixins.DestroyModelMixin,
    viewsets.GenericViewSet,
):
    stac_collection = BASE_MODELS_COLLECTION
    queryset = BaseModel.objects.all()
    serializer_class = BaseModelSerializer
    permission_classes = [IsAuthenticated]
    filter_backends = [DjangoFilterBackend, filters.SearchFilter, filters.OrderingFilter]
    filterset_fields = ["status", "visibility", "category", "is_pinned", "user", "stac_item_id"]
    search_fields = ["name"]
    ordering_fields = ["created_at", "last_modified", "star_count", "total_runs"]

    def get_queryset(self):
        qs = BaseModel.objects.all()
        user = self.request.user
        visible = Q(visibility=Visibility.PUBLIC, status=BaseModel.Status.ACTIVE)
        if not (user and user.is_authenticated):
            qs = qs.filter(visible)
        elif not is_admin(user):
            qs = qs.filter(visible | Q(user=user))
        qs = qs.annotate(local_model_count=Count("local_models", distinct=True))
        return annotate_usage(annotate_stars(qs, self.request, key_field="name"))

    def get_permissions(self):
        if self.action in {
            "create",
            "destroy",
            "pin",
            "deprecate",
            "release_service",
            "metadata",
            "stac_properties",
        }:
            return [IsAuthenticated(), IsAdmin()]
        if self.action in {"list", "retrieve"}:
            return [AllowAny()]
        return [IsAuthenticated()]

    @extend_schema(request=ModelPinSerializer, responses={200: BaseModelSerializer})
    @action(detail=True, methods=["patch"], url_path="pin")
    def pin(self, request, pk: int | None = None) -> Response:
        model = self.get_object()
        serializer = ModelPinSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        _apply_pin(model, BASE_MODELS_COLLECTION, serializer.validated_data)
        return Response(BaseModelSerializer(model).data, status=status.HTTP_200_OK)

    @extend_schema(
        request=None,
        responses={200: BaseModelSerializer, 409: OpenApiTypes.OBJECT},
        description=(
            "Retire a base model (admin only): archive and unpin the row, clear the model as a "
            "category default and, for a published model, mark its STAC item deprecated and "
            "unpinned. The API then returns the model and its local models only to their owners "
            "and admins. The inference service stays deployed, so try-now keeps working for local "
            "models built on the model; `release-service` releases the service. 409 while the "
            "model is registering."
        ),
    )
    @action(detail=True, methods=["post"], url_path="deprecate")
    def deprecate(self, request, pk: int | None = None) -> Response:
        model = self.get_object()
        with transaction.atomic():
            locked = BaseModel.objects.select_for_update().get(pk=model.pk)
            if locked.status == BaseModel.Status.REGISTERING:
                raise ResourceInUseException(f"{model.name} is still registering.")
            model.status = BaseModel.Status.ARCHIVED
            model.is_pinned = False
            model.save(update_fields=["status", "is_pinned", "last_modified"])
            if model.stac_item_id:
                # Unvalidated: an item registered under older validator rules must still retire.
                patch_item(
                    BASE_MODELS_COLLECTION,
                    model.stac_item_id,
                    {"deprecated": True, FAIR_PINNED_PROPERTY: False},
                )
        return Response(BaseModelSerializer(model).data, status=status.HTTP_200_OK)

    @extend_schema(
        request=None,
        responses={200: OpenApiTypes.OBJECT, 409: OpenApiTypes.OBJECT},
        description=(
            "Release the inference service of an archived base model (admin only). Try-now then "
            "fails for the local models built on the model. Returns `released` (false when the "
            "model doesn't have a service to release, as on a stack without a Kubernetes "
            "cluster) and "
            "`local_model_count`, the number of those local models. 409 unless the model is "
            "archived."
        ),
    )
    @action(detail=True, methods=["post"], url_path="release-service")
    def release_service(self, request, pk: int | None = None) -> Response:
        model = self.get_object()
        released = release_base_model_service(model)
        return Response({"released": released, "local_model_count": model.local_model_count})

    def create(self, request, *args, **kwargs) -> Response:
        serializer = BaseModelRegisterSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        base_model = start_registration(resolve_stac_item(serializer.validated_data), request.user)
        return Response(BaseModelSerializer(base_model).data, status=status.HTTP_202_ACCEPTED)

    def perform_destroy(self, instance: BaseModel) -> None:
        delete_base_model(instance)


def _require_dataset_access(request, stac_id: str) -> None:
    from accounts.authentication import OsmAuthentication
    from datasets.models import Dataset

    dataset = Dataset.objects.filter(stac_id=stac_id).only("user_id", "visibility").first()
    if dataset is None:
        raise NotFound("Unknown artifact.")
    if dataset.visibility == Visibility.PUBLIC:
        return
    try:
        signed_in = OsmAuthentication().authenticate(request)
    except AuthenticationFailed as exc:  # a bad token must not reveal that a private dataset exists
        raise NotFound("Unknown artifact.") from exc
    user = signed_in[0] if signed_in else None
    if not (is_admin(user) or (user is not None and dataset.user_id == user.osm_id)):
        raise NotFound("Unknown artifact.")


class StacAssetDownloadView(APIView):
    """Presigns a mirrored STAC asset; a private dataset's assets need its owner or an admin."""

    authentication_classes: list = []
    permission_classes = [AllowAny]
    throttle_classes = [FileRateThrottle]

    _COLLECTIONS = {BASE_MODELS_COLLECTION, LOCAL_MODELS_COLLECTION, DATASETS_COLLECTION}

    @extend_schema(
        description="Redirect to a presigned download for a model or dataset STAC asset.",
        responses={302: None},
    )
    def get(self, request, collection: str, item_id: str, asset: str) -> HttpResponseRedirect:
        from shared.storage import StoragePaths, presigned_get_url

        if collection not in self._COLLECTIONS or asset not in DOWNLOADABLE_STAC_ASSETS:
            raise NotFound("Unknown STAC asset.")
        if collection == DATASETS_COLLECTION:
            _require_dataset_access(request, item_id)
        prefix = StoragePaths.stac_download_prefix(collection, item_id, asset)
        listing = settings.S3_CLIENT.list_objects_v2(
            Bucket=settings.BUCKET_NAME, Prefix=prefix, MaxKeys=1
        )
        contents = listing.get("Contents") or []
        if not contents:
            raise NotFound("Asset not available.")
        return HttpResponseRedirect(presigned_get_url(contents[0]["Key"]))


class ArtifactPresignView(APIView):
    """Presigns artifacts; HEAD serves fair's URL check, private dataset files need owner/admin."""

    authentication_classes: list = []
    permission_classes = [AllowAny]
    throttle_classes = [FileRateThrottle]

    @staticmethod
    def _dataset_root() -> str:
        from shared.storage import BackendDatasetPaths

        # fair uploads dataset assets under BackendDatasetPaths.ROOT, which carries the env folder.
        return f"{settings.PARENT_BUCKET_FOLDER}/zenml/{BackendDatasetPaths.ROOT}/"

    @classmethod
    def _validated_key(cls, bucket: str, key: str) -> str:
        roots = (BASE_MODELS_COLLECTION, LOCAL_MODELS_COLLECTION)
        allowed = (
            *(f"{settings.PARENT_BUCKET_FOLDER}/zenml/{root}/" for root in roots),
            cls._dataset_root(),
        )
        if bucket != settings.BUCKET_NAME or ".." in key or not key.startswith(allowed):
            raise NotFound("Unknown artifact.")
        return key

    @extend_schema(responses={200: None, 404: None})
    def head(self, request, bucket: str, key: str) -> HttpResponse:
        from botocore.exceptions import ClientError

        resolved = self._validated_key(bucket, key)
        try:
            stored = settings.S3_CLIENT.head_object(Bucket=settings.BUCKET_NAME, Key=resolved)
        except ClientError as exc:
            if exc.response.get("Error", {}).get("Code") in {"404", "NoSuchKey"}:
                raise NotFound("Artifact not available.") from exc
            raise
        return HttpResponse(
            status=200,
            content_type="application/octet-stream",
            headers={"Content-Length": stored["ContentLength"], "Accept-Ranges": "bytes"},
        )

    @extend_schema(
        description="Redirect to a presigned download of a model or dataset artifact.",
        responses={302: None, 404: None},
    )
    def get(self, request, bucket: str, key: str) -> HttpResponseRedirect:
        from shared.storage import presigned_get_url

        resolved = self._validated_key(bucket, key)
        self._check_dataset_access(request, resolved)
        return HttpResponseRedirect(presigned_get_url(resolved))

    @classmethod
    def _check_dataset_access(cls, request, key: str) -> None:
        root = cls._dataset_root()
        if key.startswith(root):
            _require_dataset_access(request, key.removeprefix(root).split("/", 1)[0])


@extend_schema_view(
    list=extend_schema(description="List model categories. No authentication required."),
    retrieve=extend_schema(description="Retrieve one category by slug."),
    create=extend_schema(description="Create a category (admin only)."),
    update=extend_schema(description="Update a category (admin only)."),
    partial_update=extend_schema(
        description="Partially update a category (admin only). `default_model` takes the STAC "
        "item id of an active public sample in this category, or null to clear it.",
        examples=[
            OpenApiExample(
                "Set the default model",
                value={"default_model": "dinov3s-buildings"},
                request_only=True,
            )
        ],
    ),
    destroy=extend_schema(description="Delete a category (admin); blocked if a model uses it."),
)
class CategoryViewSet(viewsets.ModelViewSet):
    queryset = Category.objects.select_related("default_model")
    serializer_class = CategorySerializer
    lookup_field = "slug"

    def get_permissions(self):
        if self.action in {"list", "retrieve"}:
            return [AllowAny()]
        return [IsAuthenticated(), IsAdmin()]

    def destroy(self, request, *args, **kwargs):
        from django.db.models import ProtectedError

        try:
            return super().destroy(request, *args, **kwargs)
        except ProtectedError:
            return Response(
                {"detail": "Category is in use by one or more models and cannot be deleted."},
                status=status.HTTP_409_CONFLICT,
            )

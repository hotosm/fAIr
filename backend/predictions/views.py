import json
import uuid

import pystac
from botocore.exceptions import ClientError
from django.conf import settings
from django.core.signing import BadSignature, Signer
from django.db import transaction
from django.db.models import Q
from django.http import HttpResponse, HttpResponseRedirect
from django.shortcuts import get_object_or_404
from django_filters.rest_framework import CharFilter, DjangoFilterBackend
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import (
    OpenApiExample,
    OpenApiParameter,
    extend_schema,
    extend_schema_view,
    inline_serializer,
)
from fair.stac.inputs import require_imagery_for_inputs
from fair.stac.validators import batch_runtime, validate_inference_params
from rest_framework import filters, serializers, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import NotFound, PermissionDenied, ValidationError
from rest_framework.parsers import MultiPartParser
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView
from shapely.geometry import mapping, shape

from accounts.permissions import (
    IsAdmin,
    IsOwnerOrAdmin,
    IsOwnerOrAdminOrReadOnly,
    PublishedReadOrAuthenticatedWrite,
    is_admin,
)
from modelregistry.serializers import PinSerializer
from modelregistry.usage import model_titles, registered_model_name
from shared.enums import Visibility
from shared.exceptions import ResourceInUseException
from shared.hashtags import count_hashtags, hashtags, without_hashtags
from shared.integrations.stac import (
    BASE_MODELS_COLLECTION,
    DATASETS_COLLECTION,
    FAIR_PINNED_PROPERTY,
    LOCAL_MODELS_COLLECTION,
    PREDICTIONS_COLLECTION,
    get_cached_item,
    get_item,
    item_exists,
    set_item_property,
)
from shared.ownership import ListedFilter
from shared.public_urls import require_public_url
from shared.qgis import layer_definition, qlr_response
from shared.run_endpoints import mark_cancelled, stop_pipeline_run
from shared.serializers import HashtagSerializer, MapPointsSerializer
from shared.stars import annotate_stars
from shared.throttles import FileRateThrottle

from .models import Prediction
from .publication import publish_prediction, result_file_url, unpublish_prediction
from .serializers import (
    PREDICTION_INPUT_MAX_BYTES,
    RESULT_INPUT_SALT,
    PredictionInputSerializer,
    PredictionInputUploadSerializer,
    PredictionPublishSerializer,
    PredictionResultSerializer,
    PredictionSerializer,
    PredictionSubmitSerializer,
    presigned_output_urls,
    result_input_url,
)
from .tasks import delete_prediction_input_tiles, submit_prediction

MULTIPART_OVERHEAD_BYTES = 64 * 1024


def _dataset_chip_size(model_item: pystac.Item) -> int | None:
    dataset_id = model_item.properties.get("fair:dataset_id")
    if not dataset_id or not item_exists(DATASETS_COLLECTION, dataset_id):
        return None
    grid = get_item(DATASETS_COLLECTION, dataset_id).properties.get("tiles:tile_matrix_set")
    return grid["tileMatrix"][0]["tileWidth"] if grid else None


def _require_public_url_params(params: dict, model_item: pystac.Item) -> None:
    """Checks that each non-empty free-form `*_uri` param is a public http(s) URL."""
    spec_entries = model_item.properties.get("fair:hyperparameters_spec", [])
    spec = {entry["key"]: entry for entry in spec_entries}
    for key, value in params.items():
        entry = spec[key]
        if (
            key.endswith("_uri")
            and entry.get("type") == "str"
            and not entry.get("values")
            and value
        ):
            require_public_url(value, ("http", "https"))


class PredictionFilter(ListedFilter):
    category = CharFilter(field_name="category", help_text="Category slug of the model used.")

    class Meta:
        model = Prediction
        fields = ["local_model_stac_id", "user", "status", "visibility", "is_pinned"]


@extend_schema_view(
    list=extend_schema(description="List predictions visible to the caller."),
    retrieve=extend_schema(description="Retrieve one prediction by id."),
    submit=extend_schema(description="Enqueue an inference ZenML pipeline run."),
    run_cancel=extend_schema(description="Stop a running inference pipeline."),
    publish=extend_schema(
        request=PredictionPublishSerializer,
        description="Make the prediction public and list it in STAC (owner/admin). 409 until "
        "`results_ready`.",
    ),
    unpublish=extend_schema(
        description="Make the prediction private and take it out of STAC (owner/admin)."
    ),
    result=extend_schema(
        description="Presigned URLs for each output; PMTiles only when the result has features.",
        responses=PredictionResultSerializer,
    ),
)
class PredictionViewSet(viewsets.ReadOnlyModelViewSet):
    queryset = Prediction.objects.all()
    serializer_class = PredictionSerializer
    permission_classes = [PublishedReadOrAuthenticatedWrite, IsOwnerOrAdminOrReadOnly]
    filter_backends = [DjangoFilterBackend, filters.SearchFilter, filters.OrderingFilter]
    filterset_class = PredictionFilter
    search_fields = ["description"]
    ordering_fields = ["submitted_at", "last_polled_at", "star_count", "is_pinned"]
    throttle_scope = "prediction_submit"

    def get_queryset(self):
        user = self.request.user
        qs = Prediction.objects.with_model_details().with_star_key().select_related("user")
        qs = annotate_stars(qs, self.request, key_field="star_key")
        if not user.is_authenticated:
            return qs.filter(visibility=Visibility.PUBLIC)
        if is_admin(user):
            return qs
        return qs.filter(Q(user=user) | Q(visibility=Visibility.PUBLIC))

    def _with_titles(self, rows: list[Prediction]) -> dict:
        titles = model_titles({row.local_model_stac_id for row in rows})
        return {**self.get_serializer_context(), "model_titles": titles}

    def list(self, request, *args, **kwargs):
        queryset = self.filter_queryset(self.get_queryset())
        page = self.paginate_queryset(queryset)
        rows = list(queryset) if page is None else page
        data = self.get_serializer(rows, many=True, context=self._with_titles(rows)).data
        return Response(data) if page is None else self.get_paginated_response(data)

    def retrieve(self, request, *args, **kwargs):
        instance = self.get_object()
        return Response(self.get_serializer(instance, context=self._with_titles([instance])).data)

    def get_permissions(self):
        if self.action in {"publish", "unpublish", "submit", "run_cancel"}:
            return [IsAuthenticated(), IsOwnerOrAdmin()]
        if self.action == "pin":
            return [IsAuthenticated(), IsAdmin()]
        return super().get_permissions()

    @extend_schema(
        request=PredictionSubmitSerializer,
        examples=[
            OpenApiExample(
                "Submit with bbox",
                value={
                    "model_stac_id": "0311d82d-0f8e-4021-adc5-bb4d6b81a1d4",
                    "imagery": {
                        "image": (
                            "https://tiles.imagery.hotosm.org/raster/collections/openaerialmap/items/"
                            "62d86c65d8499800053796c4/tiles/WebMercatorQuad/{z}/{x}/{y}?assets=visual"
                        )
                    },
                    "bbox": [85.51678, 27.63133, 85.52323, 27.63743],
                    "zoom": 19,
                    "params": {"confidence_threshold": 0.25},
                },
                request_only=True,
            ),
            OpenApiExample(
                "Submit to a model with post and pre inputs",
                value={
                    "model_stac_id": "dinov3-damage",
                    "imagery": {
                        "post": "https://tiles.example.org/post-event/{z}/{x}/{y}",
                        "pre": "https://tiles.example.org/pre-event/{z}/{x}/{y}",
                    },
                    "bbox": [85.37, 28.26, 85.38, 28.27],
                    "zoom": 18,
                    "params": {"confidence_threshold": 0.0},
                },
                request_only=True,
            ),
            OpenApiExample(
                "Submit with geometry",
                value={
                    "model_stac_id": "0311d82d-0f8e-4021-adc5-bb4d6b81a1d4",
                    "image_uri": (
                        "https://tiles.imagery.hotosm.org/raster/collections/openaerialmap/items/"
                        "62d86c65d8499800053796c4/tiles/WebMercatorQuad/{z}/{x}/{y}?assets=visual"
                    ),
                    "geometry": {
                        "type": "Polygon",
                        "coordinates": [
                            [
                                [85.51678, 27.63133],
                                [85.52323, 27.63133],
                                [85.52323, 27.63743],
                                [85.51678, 27.63743],
                                [85.51678, 27.63133],
                            ]
                        ],
                    },
                    "zoom": 19,
                    "params": {"confidence_threshold": 0.25},
                },
                request_only=True,
            ),
        ],
    )
    @action(
        detail=False,
        methods=["post"],
        url_path="submit",
        throttle_classes=[ScopedRateThrottle],
    )
    def submit(self, request) -> Response:
        serializer = PredictionSubmitSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        payload = serializer.validated_data

        model_stac_id = payload["model_stac_id"]
        collection = next(
            (
                collection
                for collection in (LOCAL_MODELS_COLLECTION, BASE_MODELS_COLLECTION)
                if item_exists(collection, model_stac_id)
            ),
            None,
        )
        if collection is None:
            raise NotFound(
                f"model_stac_id '{model_stac_id}' not found in "
                "local-models or base-models collections."
            )
        model_item = get_item(collection, model_stac_id)
        if batch_runtime(model_item.assets) is None:
            raise ValidationError(
                {
                    "model_stac_id": [
                        f"'{model_stac_id}' has no batch runtime, so it serves try-now only."
                    ]
                }
            )
        try:
            input_names = require_imagery_for_inputs(model_item, payload["imagery"])
        except ValueError as exc:
            raise ValidationError({"imagery": [str(exc)]}) from exc
        if payload["params"]:
            try:
                validate_inference_params(payload["params"], model_item)
                _require_public_url_params(payload["params"], model_item)
            except ValueError as exc:
                raise ValidationError({"params": [str(exc)]}) from exc

        prediction = Prediction.objects.create(
            local_model_stac_id=payload["model_stac_id"],
            model_name=registered_model_name(payload["model_stac_id"]),
            imagery=payload["imagery"],
            primary_input=input_names[0],
            geometry=payload["geometry"],
            zoom=payload["zoom"],
            tile_size=payload.get("tile_size") or _dataset_chip_size(model_item),
            params=payload["params"],
            description=payload["description"],
            user=request.user,
        )
        submit_prediction.enqueue(prediction_id=prediction.id)
        created = Prediction.objects.with_model_details().get(pk=prediction.pk)
        return Response(
            PredictionSerializer(created, context=self._with_titles([created])).data,
            status=status.HTTP_202_ACCEPTED,
        )

    def _run_for_caller(self, run_id: str) -> Prediction:
        prediction = get_object_or_404(Prediction, zenml_run_id=run_id)
        user = self.request.user
        if not is_admin(user) and prediction.user_id != user.osm_id:
            raise PermissionDenied("Not allowed.")
        return prediction

    @action(detail=True, methods=["get"], url_path="result")
    def result(self, request, pk: int | None = None) -> Response:
        """Return presigned URLs for each output; PMTiles only when the result has features."""
        prediction = self.get_object()
        if not prediction.results_ready:
            return Response(
                {"detail": "Result not ready; wait for post-run to finish."},
                status=status.HTTP_409_CONFLICT,
            )
        urls = presigned_output_urls(prediction)
        if is_admin(request.user) or prediction.user_id == getattr(request.user, "osm_id", None):
            urls["input_url"] = result_input_url(prediction)
        return Response(PredictionResultSerializer(urls).data)

    @action(detail=True, methods=["post"], url_path="publish")
    def publish(self, request, pk: int | None = None) -> Response:
        prediction = self.get_object()
        payload = PredictionPublishSerializer(data=request.data)
        payload.is_valid(raise_exception=True)
        publish_prediction(
            prediction,
            payload.validated_data.get("license"),
            payload.validated_data["note"],
            payload.validated_data.get("imagery_license"),
        )
        return Response(
            PredictionSerializer(prediction, context=self._with_titles([prediction])).data
        )

    @action(detail=True, methods=["post"], url_path="unpublish")
    def unpublish(self, request, pk: int | None = None) -> Response:
        prediction = self.get_object()
        unpublish_prediction(prediction)
        return Response(
            PredictionSerializer(prediction, context=self._with_titles([prediction])).data
        )

    @extend_schema(
        request=PinSerializer,
        responses=PredictionSerializer,
        description="Pin or unpin a published prediction (admin only). 409 while it is private.",
    )
    @action(detail=True, methods=["patch"], url_path="pin")
    def pin(self, request, pk: int | None = None) -> Response:
        prediction = self._published_prediction()
        payload = PinSerializer(data=request.data)
        payload.is_valid(raise_exception=True)
        with transaction.atomic():
            prediction.is_pinned = payload.validated_data["is_pinned"]
            prediction.save(update_fields=["is_pinned"])
            set_item_property(
                PREDICTIONS_COLLECTION,
                prediction.stac_id,
                FAIR_PINNED_PROPERTY,
                prediction.is_pinned,
            )
        return Response(
            PredictionSerializer(prediction, context=self._with_titles([prediction])).data
        )

    @extend_schema(
        responses=MapPointsSerializer, description="One map point per listed prediction."
    )
    @action(detail=False, methods=["get"], url_path="centroid", pagination_class=None)
    def centroid(self, request) -> Response:
        points = [
            {
                "type": "Feature",
                "geometry": mapping(shape(row.geometry).centroid),
                "properties": {
                    "id": row.id,
                    "title": without_hashtags(row.description) or "Map request",
                    "category": row.category,
                },
            }
            for row in self.filter_queryset(self.get_queryset())
        ]
        return Response({"type": "FeatureCollection", "features": points})

    @extend_schema(
        responses=HashtagSerializer(many=True),
        description="Hashtags of the listed predictions and how many carry each, most used first.",
    )
    @action(detail=False, methods=["get"], url_path="hashtags", pagination_class=None)
    def hashtag_counts(self, request) -> Response:
        listed = self.filter_queryset(self.get_queryset()).values_list("description", flat=True)
        return Response(count_hashtags(hashtags(description) for description in listed))

    @extend_schema(responses={302: None, 404: None, 409: None})
    def result_file(self, request, pk: int, key_builder) -> HttpResponseRedirect:
        """Redirect to a presigned download of one result file of a published prediction."""
        from shared.storage import presigned_get_url

        return HttpResponseRedirect(presigned_get_url(key_builder(self._published_prediction().id)))

    @extend_schema(responses={(200, "application/x-qgis-layer-definition"): OpenApiTypes.BINARY})
    def qgis_layers(self, request, pk: int) -> HttpResponse:
        """A QGIS layer definition that opens a published prediction over its imagery."""
        prediction = self._published_prediction()
        item = get_cached_item(PREDICTIONS_COLLECTION, prediction.stac_id)
        keywords = item["properties"]["keywords"]
        geometry_types = [name for name in ("point", "line", "polygon") if name in keywords]
        content = layer_definition(
            item["properties"]["title"],
            "Features",
            result_file_url(prediction, "geojson"),
            prediction.imagery,
            geometry_types or ["polygon"],
        )
        return qlr_response(prediction.stac_id, content)

    def _published_prediction(self) -> Prediction:
        prediction = self.get_object()
        if prediction.visibility != Visibility.PUBLIC:
            raise ResourceInUseException(f"Prediction {prediction.id} is not published.")
        return prediction

    @extend_schema(
        request=None,
        responses=inline_serializer(
            name="PredictionRunCancelResponse",
            fields={
                "run_id": serializers.CharField(),
                "status": serializers.CharField(),
            },
        ),
    )
    @action(detail=False, methods=["post"], url_path=r"runs/(?P<run_id>[^/]+)/cancel")
    def run_cancel(self, request, run_id: str) -> Response:
        prediction = self._run_for_caller(run_id)
        stop_pipeline_run(run_id)
        if mark_cancelled(Prediction, prediction.pk):
            delete_prediction_input_tiles.enqueue(prediction_id=prediction.pk)
        prediction.refresh_from_db(fields=["status"])
        return Response({"run_id": run_id, "status": prediction.status})


class PredictionInputUploadView(APIView):
    permission_classes = [IsAuthenticated]
    parser_classes = [MultiPartParser]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "prediction_submit"

    def initial(self, request, *args, **kwargs) -> None:
        super().initial(request, *args, **kwargs)
        # Rejects an oversized body before Django reads and spools it.
        max_body_bytes = PREDICTION_INPUT_MAX_BYTES + MULTIPART_OVERHEAD_BYTES
        if int(request.META.get("CONTENT_LENGTH") or 0) > max_body_bytes:
            raise ValidationError(
                {"file": [f"file is larger than {PREDICTION_INPUT_MAX_BYTES // 2**20} MiB"]}
            )

    @extend_schema(
        request={"multipart/form-data": PredictionInputUploadSerializer},
        responses={201: PredictionInputSerializer},
        description=(
            "Upload a GeoJSON FeatureCollection, up to 10 MiB, and get a URL to pass in a "
            "prediction's params, such as buildings_geojson_uri."
        ),
    )
    def post(self, request) -> Response:
        from shared.storage import StoragePaths

        serializer = PredictionInputUploadSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        upload_id = str(uuid.uuid4())
        settings.S3_CLIENT.put_object(
            Bucket=settings.BUCKET_NAME,
            Key=StoragePaths.prediction_upload_key(upload_id),
            Body=json.dumps(serializer.validated_data["file"], separators=(",", ":")).encode(),
            ContentType="application/geo+json",
            Metadata={"user": str(request.user.pk)},
        )
        url = f"{settings.API_BASE_URL.rstrip('/')}/predictions/uploads/{upload_id}.geojson"
        return Response(
            PredictionInputSerializer({"url": url}).data, status=status.HTTP_201_CREATED
        )


class PredictionInputDownloadView(APIView):
    """Redirects to a presigned download of an upload; anyone with its random id can read it."""

    authentication_classes: list = []
    permission_classes = [AllowAny]

    @extend_schema(
        description="Redirect to a presigned download of an uploaded prediction input.",
        responses={302: None, 404: None},
    )
    def get(self, request, upload_id: uuid.UUID) -> HttpResponseRedirect:
        from shared.storage import StoragePaths, presigned_get_url

        key = StoragePaths.prediction_upload_key(str(upload_id))
        try:
            settings.S3_CLIENT.head_object(Bucket=settings.BUCKET_NAME, Key=key)
        except ClientError as exc:
            if exc.response.get("Error", {}).get("Code") in {"404", "NoSuchKey"}:
                raise NotFound("Unknown upload.") from exc
            raise
        return HttpResponseRedirect(presigned_get_url(key))


def _valid_result_token(pk: int, token: str) -> bool:
    try:
        Signer(salt=RESULT_INPUT_SALT).unsign(f"{pk}:{token}")
    except BadSignature:
        return False
    return True


class PredictionResultInputView(APIView):
    authentication_classes: list = []
    permission_classes = [AllowAny]
    throttle_classes = [FileRateThrottle]

    @extend_schema(
        description=(
            "Redirect to a presigned download of a prediction's result GeoJSON, for a model to "
            "read as an input. Needs the `token` from `/predictions/{id}/result/` unless the "
            "prediction is public. 409 until `results_ready`."
        ),
        parameters=[OpenApiParameter("token", str, OpenApiParameter.QUERY, required=False)],
        responses={302: None, 404: None, 409: None},
    )
    def get(self, request, pk: int) -> HttpResponse:
        from shared.storage import StoragePaths, presigned_get_url

        prediction = Prediction.objects.filter(pk=pk).first()
        # An unknown id and a private one without its token answer alike, so ids can't be probed.
        if prediction is None or (
            prediction.visibility != Visibility.PUBLIC
            and not _valid_result_token(pk, request.query_params.get("token", ""))
        ):
            raise NotFound("Unknown prediction.")
        if not prediction.results_ready:
            return Response(
                {"detail": "Result not ready; wait for post-run to finish."},
                status=status.HTTP_409_CONFLICT,
            )
        return HttpResponseRedirect(
            presigned_get_url(StoragePaths.prediction_geojson_key(prediction.id))
        )

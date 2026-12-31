import secrets
import shutil

from django.conf import settings
from django.contrib.gis.db.models import Union
from django.contrib.gis.db.models.functions import Centroid
from django.db import transaction
from django.db.models import Count, Exists, OuterRef, Q, QuerySet
from django.http import HttpResponse, HttpResponseRedirect
from django.shortcuts import get_object_or_404
from django.utils import timezone
from django.utils.text import slugify
from django_filters.rest_framework import BooleanFilter, DjangoFilterBackend
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import (
    OpenApiExample,
    OpenApiRequest,
    OpenApiResponse,
    extend_schema,
    extend_schema_view,
)
from gpxpy.gpx import GPX, GPXTrack, GPXTrackPoint, GPXTrackSegment
from rest_framework import filters, mixins, status, viewsets
from rest_framework.decorators import action
from rest_framework.parsers import JSONParser, MultiPartParser
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework_gis.filters import InBBoxFilter
from upath import UPath

from accounts.permissions import (
    IsAdmin,
    IsOwnerOrAdmin,
    IsOwnerOrAdminOrReadOnly,
    PublishedReadOrAuthenticatedWrite,
    is_admin,
)
from modelregistry.serializers import PinSerializer
from shared.enums import LocalModelStatus, Visibility
from shared.exceptions import (
    ResourceInUseException,
    RunAlreadyFinishedException,
    ValidationException,
)
from shared.hashtags import DatasetSearchFilter, count_hashtags, hashtags
from shared.imagery_license import ImageryLicenseSerializer, require_imagery_license
from shared.integrations.stac import (
    DATASETS_COLLECTION,
    FAIR_PINNED_PROPERTY,
    get_dataset,
    item_keywords,
    publish_item,
    set_item_property,
)
from shared.ownership import ListedFilter
from shared.qgis import layer_definition, qlr_response
from shared.serializers import HashtagSerializer, MapPointsSerializer
from shared.stac_expand import StacExpandMixin
from shared.storage import StoragePaths, presigned_get_url

from .deletion import delete_dataset
from .models import AOI, Dataset
from .serializers import AOISerializer, DatasetCreateSerializer, DatasetSerializer
from .tasks import build_dataset, publish_dataset_to_hf

# https://huggingface.co/docs/huggingface_hub/package_reference/utilities#huggingface_hub.utils.validate_repo_id
HF_REPO_NAME_MAX_LENGTH = 96


class DatasetFilter(ListedFilter):
    latest = BooleanFilter(
        method="filter_latest", help_text="true leaves out datasets with a newer public version."
    )

    class Meta:
        model = Dataset
        fields = ["status", "visibility", "category", "user", "is_pinned"]

    def filter_latest(self, queryset: QuerySet, name: str, value: bool) -> QuerySet:
        if not value:
            return queryset
        newer = Dataset.objects.filter(
            title=OuterRef("title"),
            status=Dataset.Status.BUILT,
            visibility=Visibility.PUBLIC,
            created_at__gt=OuterRef("created_at"),
        )
        return queryset.exclude(Exists(newer))


@extend_schema_view(
    list=extend_schema(
        description=(
            "List datasets the caller can read. Default response is DB-only. "
            "Pass `?expand=stac` to inline catalog metadata from STAC per row."
        ),
    ),
    retrieve=extend_schema(
        description=(
            "Retrieve one dataset by id. Pass `?expand=stac` to inline catalog metadata from STAC."
        ),
    ),
    update=extend_schema(description="Replace a dataset (owner/admin only)."),
    partial_update=extend_schema(description="Patch a dataset (owner/admin only)."),
    destroy=extend_schema(
        description=(
            "Delete a dataset and its STAC versions (owner/admin only). 409 while it is "
            "building or training runs use it."
        )
    ),
    pin=extend_schema(
        description=(
            "Pin or unpin a dataset (admin only) and mirror it to the item's `fair:pinned`."
        ),
    ),
    build=extend_schema(description="Submit a dataset build job for the given AOIs."),
    cancel=extend_schema(
        description=(
            "Cancel a dataset that is building (owner/admin only): it becomes `failed` with "
            "the error `Cancelled`. 409 when it is not building."
        ),
    ),
)
class DatasetViewSet(
    StacExpandMixin,
    mixins.ListModelMixin,
    mixins.RetrieveModelMixin,
    mixins.UpdateModelMixin,
    mixins.DestroyModelMixin,
    viewsets.GenericViewSet,
):
    """Datasets are created by the `build` action."""

    stac_collection = DATASETS_COLLECTION
    stac_id_field = "stac_id"
    queryset = Dataset.objects.all()
    serializer_class = DatasetSerializer
    permission_classes = [PublishedReadOrAuthenticatedWrite, IsOwnerOrAdminOrReadOnly]
    filter_backends = [DjangoFilterBackend, filters.OrderingFilter, DatasetSearchFilter]
    filterset_class = DatasetFilter
    search_fields = ["title", "stac_id"]
    ordering_fields = [
        "created_at",
        "last_modified",
        "star_count",
        "models_count",
        "is_pinned",
    ]

    def get_queryset(self):
        from shared.stars import annotate_stars

        qs = Dataset.objects.all()
        user = self.request.user
        if not user.is_authenticated:
            qs = qs.filter(visibility=Visibility.PUBLIC)
        elif not is_admin(user):
            qs = qs.filter(Q(user=user) | Q(visibility=Visibility.PUBLIC))
        published_models = Q(
            training_runs__local_model__visibility=Visibility.PUBLIC,
            training_runs__local_model__status=LocalModelStatus.ACTIVE,
        ) & ~Q(training_runs__local_model__stac_item_id="")
        qs = qs.annotate(
            models_count=Count("training_runs__local_model", distinct=True, filter=published_models)
        ).order_by("-created_at")
        return annotate_stars(qs, self.request)

    def get_permissions(self):
        if self.action in {"pin", "publish_hf"}:
            return [IsAuthenticated(), IsAdmin()]
        if self.action in {"publish", "unpublish", "build", "cancel"}:
            return [IsAuthenticated(), IsOwnerOrAdmin()]
        return super().get_permissions()

    def stac_id_to_expand(self, row: Dataset) -> str | None:
        return str(row.stac_id) if row.status == Dataset.Status.BUILT else None

    def perform_destroy(self, instance: Dataset) -> None:
        delete_dataset(instance)

    @extend_schema(request=ImageryLicenseSerializer, responses={200: DatasetSerializer})
    @action(detail=True, methods=["post"], url_path="publish")
    def publish(self, request, pk: int | None = None) -> Response:
        dataset = self._built_dataset()
        self._require_imagery_license(dataset)
        dataset.visibility = Visibility.PUBLIC
        dataset.save(update_fields=["visibility", "last_modified"])
        return Response(self.get_serializer(dataset).data, status=status.HTTP_200_OK)

    @extend_schema(request=None, responses={200: DatasetSerializer})
    @action(detail=True, methods=["post"], url_path="unpublish")
    def unpublish(self, request, pk: int | None = None) -> Response:
        dataset = self.get_object()
        dataset.visibility = Visibility.PRIVATE
        dataset.save(update_fields=["visibility", "last_modified"])
        return Response(self.get_serializer(dataset).data, status=status.HTTP_200_OK)

    @extend_schema(request=None, responses={200: DatasetSerializer})
    @action(detail=True, methods=["post"], url_path="cancel")
    def cancel(self, request, pk: int | None = None) -> Response:
        dataset = self.get_object()
        cancelled = Dataset.objects.filter(pk=dataset.pk, status=Dataset.Status.BUILDING).update(
            status=Dataset.Status.FAILED, error="Cancelled", last_modified=timezone.now()
        )
        if not cancelled:
            raise RunAlreadyFinishedException(f"{dataset.title} is not building.")
        dataset.refresh_from_db()
        return Response(self.get_serializer(dataset).data, status=status.HTTP_200_OK)

    @extend_schema(request=ImageryLicenseSerializer, responses={202: None})
    @action(detail=True, methods=["post"], url_path="publish-hf")
    def publish_hf(self, request, pk: int | None = None) -> Response:
        dataset = self.get_object()
        if not (settings.HF_DATASET_ORG and settings.HF_TOKEN):
            raise ValidationException("Publishing to Hugging Face is not set up on this server.")
        if dataset.status != Dataset.Status.BUILT:
            raise ResourceInUseException(f"{dataset.title} is not built.")
        if len(dataset.stac_id) > HF_REPO_NAME_MAX_LENGTH:
            raise ValidationException(
                f"{dataset.stac_id} is longer than the {HF_REPO_NAME_MAX_LENGTH} characters "
                "a Hugging Face repo name allows."
            )
        if len(dataset.imagery) != 1:
            raise ValidationException("Only a dataset with one imagery input can be published.")
        self._require_imagery_license(dataset)
        publish_dataset_to_hf.enqueue(dataset_id=dataset.id)
        return Response(status=status.HTTP_202_ACCEPTED)

    @extend_schema(responses=MapPointsSerializer, description="One map point per listed dataset.")
    @action(detail=False, methods=["get"], url_path="centroid", pagination_class=None)
    def centroid(self, request) -> Response:
        rows = self.filter_queryset(self.get_queryset()).annotate(
            center=Centroid(Union("aois__geom"))
        )
        points = [
            {
                "type": "Feature",
                "geometry": {"type": "Point", "coordinates": row.center.coords}
                if row.center
                else None,
                "properties": {"id": row.id, "title": row.title, "category": row.category_id},
            }
            for row in rows
        ]
        return Response({"type": "FeatureCollection", "features": points})

    @extend_schema(
        responses=HashtagSerializer(many=True),
        description="Hashtags of the listed datasets and how many carry each, most used first.",
    )
    @action(detail=False, methods=["get"], url_path="hashtags", pagination_class=None)
    def hashtag_counts(self, request) -> Response:
        listed = self.filter_queryset(self.get_queryset()).values_list("stac_id", flat=True)
        keywords = item_keywords(DATASETS_COLLECTION)
        return Response(count_hashtags(keywords.get(stac_id, []) for stac_id in listed))

    @extend_schema(responses={302: None, 404: None, 409: None})
    def labels_geojson(self, request, pk: int | None = None) -> HttpResponseRedirect:
        """Redirect to a presigned download of the labels as GeoJSON."""
        dataset = self._built_dataset()
        return HttpResponseRedirect(
            presigned_get_url(StoragePaths.dataset_labels_geojson_key(dataset.stac_id))
        )

    @extend_schema(responses={(200, "application/x-qgis-layer-definition"): OpenApiTypes.BINARY})
    def qgis_layers(self, request, pk: int | None = None) -> HttpResponse:
        """A QGIS layer definition that opens the labels over the imagery."""
        dataset = self._built_dataset()
        keywords = get_dataset(dataset.stac_id).properties["keywords"]
        geometry_types = [name for name in ("point", "line", "polygon") if name in keywords]
        labels_url = f"{settings.API_BASE_URL.rstrip('/')}/datasets/{dataset.id}/labels.geojson"
        content = layer_definition(
            dataset.title, "Labels", labels_url, dataset.imagery, geometry_types
        )
        return qlr_response(dataset.stac_id, content)

    def _require_imagery_license(self, dataset: Dataset) -> None:
        payload = ImageryLicenseSerializer(data=self.request.data)
        payload.is_valid(raise_exception=True)
        item = get_dataset(str(dataset.stac_id))
        stated = payload.validated_data.get("imagery_license")
        imagery: dict[str, str] = dataset.imagery  # type: ignore[assignment]
        if require_imagery_license(item, "source", imagery, stated):
            publish_item(DATASETS_COLLECTION, item)

    def _built_dataset(self) -> Dataset:
        dataset = self.get_object()
        if dataset.status != Dataset.Status.BUILT:
            raise ResourceInUseException(f"{dataset.title} is not built.")
        return dataset

    @extend_schema(request=PinSerializer, responses={200: DatasetSerializer})
    @action(detail=True, methods=["patch"], url_path="pin")
    def pin(self, request, pk: int | None = None) -> Response:
        dataset = self._built_dataset()
        payload = PinSerializer(data=request.data)
        payload.is_valid(raise_exception=True)
        with transaction.atomic():
            dataset.is_pinned = payload.validated_data["is_pinned"]
            dataset.save(update_fields=["is_pinned", "last_modified"])
            stac_item = set_item_property(
                DATASETS_COLLECTION, dataset.stac_id, FAIR_PINNED_PROPERTY, dataset.is_pinned
            )
        serializer = self.get_serializer(
            dataset,
            context={
                **self.get_serializer_context(),
                "stac_items_by_id": {(DATASETS_COLLECTION, dataset.stac_id): stac_item},
            },
        )
        return Response(serializer.data, status=status.HTTP_200_OK)

    @extend_schema(
        request={
            "application/json": DatasetCreateSerializer,
            "multipart/form-data": OpenApiRequest(
                DatasetCreateSerializer,
                encoding={
                    name: {"contentType": "application/json"}
                    for name in ("imagery", "aoi_ids", "label_tasks", "osm_tags", "keywords")
                },
            ),
        },
        responses={202: DatasetSerializer},
        examples=[
            OpenApiExample(
                "Buildings dataset",
                value={
                    "title": "banepa-buildings",
                    "description": "Buildings training dataset",
                    "imagery": {
                        "image": (
                            "https://tiles.imagery.hotosm.org/raster/collections/openaerialmap/items/"
                            "62d86c65d8499800053796c4/tiles/WebMercatorQuad/{z}/{x}/{y}?assets=visual"
                        )
                    },
                    "category": "buildings",
                    "zoom": 19,
                    "aoi_ids": [1],
                    "label_tasks": ["semantic-segmentation"],
                    "osm_tags": {"building": ["*"]},
                    "keywords": ["building", "polygon"],
                    "label_type": "vector",
                    "geometry_types": ["polygon"],
                },
                request_only=True,
            ),
            OpenApiExample(
                "Damage dataset with pre-event imagery and labels from a GeoJSON URL",
                value={
                    "title": "earthquake-damage",
                    "description": "Building damage labels from a field survey",
                    "imagery": {
                        "post": "https://tiles.example.org/post-event/{z}/{x}/{y}",
                        "pre": "https://tiles.example.org/pre-event/{z}/{x}/{y}",
                    },
                    "category": "buildings",
                    "zoom": 18,
                    "aoi_ids": [1],
                    "label_tasks": ["semantic-segmentation"],
                    "labels_url": "https://example.org/damage-survey.geojson",
                    "class_property": "damage",
                    "providers": [
                        {
                            "name": "Example Mappers",
                            "roles": ["producer", "licensor"],
                            "url": "https://example.org",
                        }
                    ],
                    "keywords": ["building", "polygon"],
                    "label_type": "vector",
                    "geometry_types": ["polygon"],
                },
                request_only=True,
            ),
        ],
    )
    @action(
        detail=False,
        methods=["post"],
        url_path="build",
        parser_classes=[JSONParser, MultiPartParser],
    )
    def build(self, request) -> Response:
        serializer = DatasetCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        payload = serializer.validated_data

        aoi_qs = AOI.objects.filter(id__in=payload["aoi_ids"], user=request.user)
        if aoi_qs.count() != len(payload["aoi_ids"]):
            return Response(
                {"detail": "One or more aoi_ids not found or not owned by user."},
                status=status.HTTP_404_NOT_FOUND,
            )

        stac_id = _slugify(payload["title"])
        labels_file_uri = None
        try:
            if "labels_file" in payload:
                # The build runs in a worker, so the upload waits in object storage until then.
                labels_file_uri = StoragePaths.dataset_source_labels_uri(stac_id)
                upload = payload["labels_file"]
                upload.seek(0)
                with UPath(labels_file_uri).open("wb") as target:
                    shutil.copyfileobj(upload, target)
            # The task row lives in the same database, so it commits or rolls back with the dataset.
            with transaction.atomic():
                dataset = Dataset.objects.create(
                    stac_id=stac_id,
                    title=payload["title"],
                    imagery=payload["imagery"],
                    primary_input=next(iter(payload["imagery"])),
                    category=payload["category"],
                    status=Dataset.Status.BUILDING,
                    user=request.user,
                )
                aoi_qs.update(dataset=dataset)
                build_dataset.enqueue(
                    dataset_id=dataset.id,
                    description=payload["description"],
                    label_tasks=payload["label_tasks"],
                    keywords=[*payload["keywords"], *hashtags(payload["description"])],
                    label_type=payload["label_type"],
                    zoom=payload["zoom"],
                    geometry_types=payload["geometry_types"],
                    osm_tags=payload.get("osm_tags"),
                    osm_source=payload["osm_source"],
                    labels_url=payload.get("labels_url"),
                    labels_file_uri=labels_file_uri,
                    labels_license=payload.get("labels_license"),
                    providers=payload.get("providers"),
                    class_property=payload["class_property"],
                    imagery_quality=payload["imagery_quality"],
                    imagery_format=payload["imagery_format"],
                    tile_size=payload.get("tile_size"),
                    neighbour_rings=payload["neighbour_rings"],
                    negative_sample_percent=payload["negative_sample_percent"],
                    drop_edge_tiles=payload["drop_edge_tiles"],
                )
        except Exception:
            if labels_file_uri:
                UPath(labels_file_uri).unlink(missing_ok=True)
            raise
        return Response(DatasetSerializer(dataset).data, status=status.HTTP_202_ACCEPTED)


@extend_schema_view(
    list=extend_schema(description="List AOIs visible to the caller, optionally filtered by bbox."),
    create=extend_schema(
        description="Create an AOI polygon owned by the caller.",
        examples=[
            OpenApiExample(
                "Banepa AOI",
                value={
                    "type": "Feature",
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
                    "properties": {"dataset": None},
                },
                request_only=True,
            )
        ],
    ),
    retrieve=extend_schema(description="Retrieve one AOI by id."),
    update=extend_schema(description="Replace an AOI (owner/admin only)."),
    partial_update=extend_schema(description="Patch an AOI (owner/admin only)."),
    destroy=extend_schema(description="Delete an AOI (owner/admin only)."),
)
class AOIViewSet(viewsets.ModelViewSet):
    queryset = AOI.objects.all()
    serializer_class = AOISerializer
    permission_classes = [IsAuthenticated, IsOwnerOrAdminOrReadOnly]
    filter_backends = [DjangoFilterBackend, InBBoxFilter]
    filterset_fields = ["dataset", "user"]
    bbox_filter_field = "geom"
    bbox_filter_include_overlapping = True

    def perform_create(self, serializer) -> None:
        serializer.save(user=self.request.user)


@extend_schema(tags=["datasets"])
class GenerateGpxView(APIView):
    permission_classes = [IsAuthenticated]

    @extend_schema(
        description="Export the AOI's polygon boundary as a GPX track XML file.",
        responses=OpenApiResponse(
            OpenApiTypes.STR,
            description="GPX track XML for the AOI's polygon boundary.",
        ),
    )
    def get(self, request, aoi_id: int) -> HttpResponse:
        aoi = get_object_or_404(AOI, id=aoi_id)
        gpx = GPX()
        track = GPXTrack(name=f"AOI {aoi.id}")
        gpx.tracks.append(track)
        segment = GPXTrackSegment()
        track.segments.append(segment)
        for x, y in aoi.geom.coords[0]:
            segment.points.append(GPXTrackPoint(latitude=y, longitude=x))
        return HttpResponse(gpx.to_xml(), content_type="application/xml")


def _slugify(value: str) -> str:
    base = slugify(value) or "untitled"
    return f"{base}-{secrets.token_hex(3)}"


__all__ = ["AOIViewSet", "DatasetViewSet", "GenerateGpxView"]

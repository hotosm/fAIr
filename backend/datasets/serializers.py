from typing import Any

from django.conf import settings
from django.core.files.uploadedfile import UploadedFile
from django.core.validators import URLValidator
from django.utils.http import MAX_URL_LENGTH
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import extend_schema_field
from fair.bundle import (
    DEFAULT_IMAGERY_FORMAT,
    DEFAULT_IMAGERY_QUALITY,
    IMAGERY_FORMATS,
    IMAGERY_QUALITIES,
)
from fair.datasets import DEFAULT_CLASS_PROPERTY
from fair.osm import ENGINES, check_tags
from rest_framework import serializers
from rest_framework_gis.serializers import GeoFeatureModelSerializer

from accounts.serializers import UserSerializer
from modelregistry.models import Category
from shared.integrations.stac import DATASETS_COLLECTION
from shared.serializers import (
    MAX_ZOOM,
    MIN_ZOOM,
    TMS_PLACEHOLDERS,
    JSONFormDictField,
    JSONFormListField,
    OwnerOnlyErrorMixin,
    StacFacetSerializer,
    imagery_from_shorthand,
    validate_input_imagery,
    validate_public_url,
)

from .label_sources import (
    LABELS_MAX_BYTES,
    LABELS_PARQUET_MAX_BYTES,
    LABELS_URL_MAX_REDIRECTS,
    LABELS_URL_TIMEOUT_SECONDS,
    PARQUET_MAGIC,
    labels_max_bytes,
)
from .models import AOI, Dataset
from .tile_selection import DEFAULT_NEGATIVE_SAMPLE_PERCENT, DEFAULT_NEIGHBOUR_RINGS

# https://wiki.openstreetmap.org/wiki/Elements: keys and values are up to 255 characters.
OSM_TAG_MAX_LENGTH = 255


def _validate_tms_url(value: str) -> str:
    missing = [p for p in TMS_PLACEHOLDERS if p not in value]
    if missing:
        raise serializers.ValidationError(
            f"TMS URL must contain placeholders: {', '.join(missing)}"
        )
    return validate_public_url(value, ("http", "https"))


class ProviderSerializer(serializers.Serializer):
    """STAC provider. fAIr hosts the dataset, so the `host` role is refused."""

    name = serializers.CharField(max_length=200)
    roles = serializers.ListField(
        child=serializers.ChoiceField(choices=["producer", "licensor", "processor"]), min_length=1
    )
    url = serializers.URLField(required=False, validators=[URLValidator(schemes=["http", "https"])])
    description = serializers.CharField(required=False, max_length=500)


class DatasetCreateSerializer(serializers.Serializer):
    title = serializers.CharField(max_length=200)
    description = serializers.CharField()
    imagery = JSONFormDictField(
        child=serializers.URLField(max_length=MAX_URL_LENGTH),
        required=False,
        allow_empty=False,
        help_text=(
            "TMS imagery for each model input, keyed by the input's name, e.g. "
            '{"post": "https://.../{z}/{x}/{y}", "pre": "https://.../{z}/{x}/{y}"}; a single-image '
            'model reads {"image": ...}. The first entry is the dataset\'s primary imagery, and '
            "the dataset keeps the tiles that every input has imagery for."
        ),
    )
    source_imagery = serializers.URLField(
        max_length=MAX_URL_LENGTH,
        required=False,
        help_text='Shorthand for imagery {"image": ...}; give either imagery or source_imagery.',
    )
    category = serializers.SlugRelatedField(slug_field="slug", queryset=Category.objects.all())
    zoom = serializers.IntegerField(min_value=MIN_ZOOM, max_value=MAX_ZOOM)
    aoi_ids = JSONFormListField(child=serializers.IntegerField(), min_length=1)
    label_tasks = JSONFormListField(
        child=serializers.ChoiceField(
            choices=[
                "semantic-segmentation",
                "instance-segmentation",
                "object-detection",
                "classification",
            ]
        ),
        min_length=1,
    )
    osm_tags = JSONFormDictField(
        child=serializers.ListField(
            child=serializers.CharField(max_length=OSM_TAG_MAX_LENGTH), min_length=1
        ),
        required=False,
        allow_empty=False,
        help_text=(
            'OSM tags for the labels, e.g. {"building": ["*"]}. Give one of osm_tags, '
            "labels_file or labels_url."
        ),
    )
    osm_source = serializers.ChoiceField(
        choices=list(ENGINES),
        required=False,
        help_text=(
            "Where osm_tags are read from: raw-data (HOT's Raw Data API, the default) or postpass."
        ),
    )
    labels_file = serializers.FileField(
        required=False,
        help_text=(
            f"GeoJSON FeatureCollection (up to {LABELS_MAX_BYTES // 2**20} MiB) or GeoParquet "
            f"(up to {LABELS_PARQUET_MAX_BYTES // 2**20} MiB) upload, sent as "
            "multipart/form-data; each feature "
            "names its class in class_property."
        ),
    )
    labels_url = serializers.URLField(
        required=False,
        help_text=(
            "Public https URL of a GeoJSON FeatureCollection or a GeoParquet file; each feature "
            "names its class in class_property. It is downloaded when the dataset builds, up to "
            f"{LABELS_MAX_BYTES // 2**20} MiB for GeoJSON or "
            f"{LABELS_PARQUET_MAX_BYTES // 2**20} MiB for "
            f"GeoParquet, within {LABELS_URL_TIMEOUT_SECONDS} s, following up "
            f"to {LABELS_URL_MAX_REDIRECTS} redirects to other public https URLs."
        ),
    )
    labels_license = serializers.CharField(
        required=False,
        max_length=64,
        help_text=(
            "SPDX id of the license of labels_file or labels_url, e.g. CC-BY-4.0 (the default)."
        ),
    )
    providers = JSONFormListField(
        child=ProviderSerializer(),
        required=False,
        min_length=1,
        max_length=10,
        help_text=(
            "Who made the dataset, as up to 10 STAC providers; at least one needs the producer "
            "role. The caller's account is added as processor unless a provider already has its "
            "username. Without providers, the caller's account is the producer."
        ),
    )
    class_property = serializers.CharField(
        required=False,
        max_length=200,
        help_text=(
            f'Feature property holding the class (default "{DEFAULT_CLASS_PROPERTY}"); '
            "comma-separated when features hold their class in different properties, "
            'such as "building,destroyed:building".'
        ),
    )
    imagery_quality = serializers.ChoiceField(
        choices=list(IMAGERY_QUALITIES),
        default=DEFAULT_IMAGERY_QUALITY,
        help_text=(
            f"WebP quality of the dataset's imagery files (default {DEFAULT_IMAGERY_QUALITY}); "
            "lossless keeps every pixel, high and medium are smaller."
        ),
    )
    imagery_format = serializers.ChoiceField(
        choices=list(IMAGERY_FORMATS),
        default=DEFAULT_IMAGERY_FORMAT,
        help_text=(
            f"Format of the dataset's imagery (default {DEFAULT_IMAGERY_FORMAT}). cog adds one "
            "Cloud Optimized GeoTIFF of each input to the PMTiles, for QGIS and Python; the build "
            "fails when the AOIs are too far apart for one file."
        ),
    )
    tile_size = serializers.IntegerField(
        required=False,
        min_value=settings.TILE_SIZE_MIN,
        max_value=settings.TILE_SIZE_MAX,
        help_text=(
            "Chip width and height in pixels, added to each imagery URL as tilesize, which "
            "TiTiler 2.0 and later support. The build fails if a chip has another size or an "
            "imagery URL already sets tilesize. Without it, chips keep the server's size."
        ),
    )
    neighbour_rings = serializers.IntegerField(
        default=DEFAULT_NEIGHBOUR_RINGS,
        min_value=0,
        max_value=2,
        help_text=(
            "Rings of AOI tiles downloaded around each tile a label intersects "
            f"(default {DEFAULT_NEIGHBOUR_RINGS})."
        ),
    )
    negative_sample_percent = serializers.IntegerField(
        default=DEFAULT_NEGATIVE_SAMPLE_PERCENT,
        min_value=0,
        max_value=100,
        help_text=(
            "Tiles without labels picked at random from the rest of the AOIs, as a percent of the "
            "number of tiles with labels and their neighbour_rings tiles, rounded up "
            f"(default {DEFAULT_NEGATIVE_SAMPLE_PERCENT}); 100 downloads all of them."
        ),
    )
    drop_edge_tiles = serializers.BooleanField(
        default=False,
        help_text=(
            "Leave out tiles that cross the edge of the AOIs. Use it when labels were mapped "
            "only inside the AOIs."
        ),
    )
    keywords = JSONFormListField(child=serializers.CharField(max_length=80), min_length=1)
    label_type = serializers.ChoiceField(choices=["vector", "raster"], default="vector")
    geometry_types = JSONFormListField(
        child=serializers.ChoiceField(choices=["point", "line", "polygon"]),
        min_length=1,
        help_text=(
            "Geometry types the labels may have, one or more. OSM labels are fetched for these "
            "types; the build fails when a label in labels_file or labels_url has another type."
        ),
    )

    def validate_source_imagery(self, value: str) -> str:
        return _validate_tms_url(value)

    def validate_imagery(self, value: dict[str, str]) -> dict[str, str]:
        return validate_input_imagery(value, _validate_tms_url)

    def validate_osm_tags(self, value: dict[str, list[str]]) -> dict[str, list[str]]:
        if invalid := [key for key in value if not key.strip() or len(key) > OSM_TAG_MAX_LENGTH]:
            raise serializers.ValidationError(
                f"OSM keys must be 1 to {OSM_TAG_MAX_LENGTH} characters, got {invalid}"
            )
        try:
            return check_tags(value)
        # The worker applies the same check, so a bad tag list is refused here with its reason.
        except ValueError as error:
            raise serializers.ValidationError(str(error)) from error

    def validate_class_property(self, value: str) -> str:
        names = list(dict.fromkeys(name.strip() for name in value.split(",") if name.strip()))
        if not names:
            raise serializers.ValidationError("class_property names no property")
        for name in names:
            if name in {"geometry", "bbox"}:
                raise serializers.ValidationError(f"{name!r} is a column of labels.parquet itself")
        return ",".join(names)

    def validate_providers(self, value: list[dict[str, Any]]) -> list[dict[str, Any]]:
        if not any("producer" in provider["roles"] for provider in value):
            raise serializers.ValidationError("Give at least one provider the producer role.")
        return value

    def validate_labels_url(self, value: str) -> str:
        return validate_public_url(value, ("https",))

    def validate_labels_file(self, value: UploadedFile) -> UploadedFile:
        head = value.read(len(PARQUET_MAGIC))
        value.seek(0)
        limit = labels_max_bytes(head)
        if value.size is None or value.size > limit:
            raise serializers.ValidationError(f"labels_file is larger than {limit} bytes")
        return value

    def validate(self, attrs: dict) -> dict:
        sources = [name for name in ("osm_tags", "labels_file", "labels_url") if name in attrs]
        if len(sources) != 1:
            raise serializers.ValidationError(
                {"osm_tags": ["Give exactly one of osm_tags, labels_file or labels_url."]}
            )
        if "osm_source" in attrs and "osm_tags" not in attrs:
            raise serializers.ValidationError(
                {"osm_source": ["Give osm_source only with osm_tags."]}
            )
        if "osm_tags" in attrs and "class_property" in attrs:
            raise serializers.ValidationError(
                {
                    "class_property": [
                        "class_property names a property of labels_file or labels_url."
                    ]
                }
            )
        if "osm_tags" in attrs and "labels_license" in attrs:
            raise serializers.ValidationError(
                {
                    "labels_license": [
                        "OSM labels are ODbL-1.0; labels_license is for your own labels."
                    ]
                }
            )
        attrs.setdefault("class_property", DEFAULT_CLASS_PROPERTY)
        attrs.setdefault("osm_source", "raw-data")
        return imagery_from_shorthand(attrs, "source_imagery")


class DatasetAssetsSerializer(serializers.Serializer):
    chips = serializers.DictField(
        child=serializers.URLField(), help_text="Chips of each model input, by input name."
    )
    labels = serializers.URLField()


class DatasetSerializer(OwnerOnlyErrorMixin, serializers.ModelSerializer):
    user = UserSerializer(read_only=True)
    category = serializers.SlugRelatedField(slug_field="slug", read_only=True)
    stac_url = serializers.SerializerMethodField()
    star_count = serializers.IntegerField(read_only=True, default=0)
    is_starred = serializers.BooleanField(read_only=True, default=False)
    models_count = serializers.IntegerField(
        read_only=True, default=0, help_text="Public local models trained on this dataset."
    )
    stac = serializers.SerializerMethodField()
    assets = serializers.SerializerMethodField()
    source_imagery = serializers.SerializerMethodField(help_text="Imagery of the primary input.")

    class Meta:
        model = Dataset
        fields = [
            "id",
            "stac_id",
            "title",
            "imagery",
            "source_imagery",
            "category",
            "status",
            "error",
            "visibility",
            "stac_url",
            "user",
            "star_count",
            "is_starred",
            "is_pinned",
            "models_count",
            "stac",
            "assets",
            "created_at",
            "last_modified",
        ]
        read_only_fields = [
            "id",
            "stac_id",
            "imagery",
            "status",
            "error",
            "visibility",
            "stac_url",
            "user",
            "star_count",
            "is_starred",
            "is_pinned",
            "models_count",
            "stac",
            "assets",
            "created_at",
            "last_modified",
        ]

    def get_stac_url(self, obj: Dataset) -> str:
        return f"{settings.FAIR_STAC_API_URL}/collections/{DATASETS_COLLECTION}/items/{obj.stac_id}"

    @extend_schema_field(StacFacetSerializer(allow_null=True))
    def get_stac(self, obj: Dataset) -> dict | None:
        items = self.context.get("stac_items_by_id") or {}
        return items.get((DATASETS_COLLECTION, obj.stac_id))

    def validate(self, attrs: dict) -> dict:
        if fixed := sorted({"imagery", "source_imagery"} & set(self.initial_data)):
            raise serializers.ValidationError(
                {name: "Imagery is set when the dataset is built." for name in fixed}
            )
        return attrs

    @extend_schema_field(OpenApiTypes.URI)
    def get_source_imagery(self, obj: Dataset) -> str:
        return obj.primary_imagery

    @extend_schema_field(DatasetAssetsSerializer(allow_null=True))
    def get_assets(self, obj: Dataset) -> dict[str, object] | None:
        if obj.status != Dataset.Status.BUILT:
            return None
        from shared.storage import StoragePaths, presigned_get_url

        stac_id = str(obj.stac_id)
        imagery: dict[str, str] = obj.imagery  # type: ignore[assignment]
        return {
            "labels": presigned_get_url(StoragePaths.dataset_labels_geojson_key(stac_id)),
            "chips": {
                name: presigned_get_url(StoragePaths.dataset_chips_dir_key(stac_id, name))
                for name in imagery
            },
        }


class AOISerializer(GeoFeatureModelSerializer):
    user = UserSerializer(read_only=True)

    class Meta:
        model = AOI
        geo_field = "geom"
        # Inline the pk in `properties` rather than the GeoJSON top-level "id"
        # so drf-spectacular's GIS extension can build the schema cleanly.
        id_field = False
        auto_bbox = False
        fields = ["id", "dataset", "geom", "user", "created_at", "last_modified"]
        read_only_fields = ["id", "user", "created_at", "last_modified"]

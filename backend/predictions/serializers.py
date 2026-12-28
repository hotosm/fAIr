import json
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

import mercantile
from django.conf import settings
from django.core.signing import Signer
from django.utils.http import MAX_URL_LENGTH
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import extend_schema_field
from pyproj import CRS
from rest_framework import serializers
from shapely.errors import GEOSException, ShapelyError
from shapely.geometry import MultiPolygon, Polygon, box, shape
from shapely.validation import explain_validity

from accounts.serializers import UserSerializer
from shared.enums import PredictionStage
from shared.imagery_license import PUBLISH_LICENSES, ImageryLicenseSerializer
from shared.serializers import (
    MAX_ZOOM,
    MIN_ZOOM,
    OwnerOnlyErrorMixin,
    imagery_from_shorthand,
    validate_input_imagery,
    validate_public_url,
)

from .models import Prediction

_WEB_MERCATOR_BOUNDS = CRS("EPSG:3857").area_of_use.bounds


def bounding_box_tile_count(area: Polygon | MultiPolygon, zoom: int) -> int:
    """Tiles at ``zoom`` covering each part's bounding box, an upper bound on the tiles fetched."""
    parts = getattr(area, "geoms", [area])
    total = 0
    for part in parts:
        west, south, east, north = part.bounds
        top_left = mercantile.tile(west, north, zoom)
        bottom_right = mercantile.tile(east, south, zoom)
        total += (bottom_right.x - top_left.x + 1) * (bottom_right.y - top_left.y + 1)
    return total


class PredictionSubmitSerializer(serializers.Serializer):
    model_stac_id = serializers.CharField(max_length=64)
    imagery = serializers.DictField(
        child=serializers.URLField(max_length=MAX_URL_LENGTH),
        required=False,
        allow_empty=False,
        help_text=(
            "Imagery for each model input, keyed by the input's name, e.g. "
            '{"post": "https://.../{z}/{x}/{y}", "pre": "https://.../{z}/{x}/{y}"}; a single-image '
            'model reads {"image": ...}. Each is a TMS template or a TileJSON URL, and the '
            "prediction keeps the tiles that every input has imagery for."
        ),
    )
    image_uri = serializers.URLField(
        max_length=MAX_URL_LENGTH,
        required=False,
        help_text='Shorthand for imagery {"image": ...}; give either imagery or image_uri.',
    )
    bbox = serializers.ListField(
        child=serializers.FloatField(), min_length=4, max_length=4, required=False
    )
    geometry = serializers.JSONField(required=False)
    zoom = serializers.IntegerField(min_value=MIN_ZOOM, max_value=MAX_ZOOM)
    tile_size = serializers.IntegerField(
        required=False,
        min_value=settings.TILE_SIZE_MIN,
        max_value=settings.TILE_SIZE_MAX,
        help_text=(
            "Tile width and height in pixels, added to each imagery URL as tilesize, which "
            "TiTiler 2.0 and later support. Without it, the run uses the chip size recorded on "
            "the model's training dataset, or else the tile server's size, which is 512 px for a "
            "TiTiler 2.0 or later TileJSON URL. Whenever a size is set, the run fails if a tile "
            "has another size or an imagery URL already sets tilesize."
        ),
    )
    params = serializers.DictField(required=False, default=dict)
    description = serializers.CharField(required=False, allow_blank=True, default="")

    def validate_image_uri(self, value: str) -> str:
        return validate_public_url(value, ("http", "https"))

    def validate_imagery(self, value: dict[str, str]) -> dict[str, str]:
        return validate_input_imagery(
            value, lambda url: validate_public_url(url, ("http", "https"))
        )

    def validate_geometry(self, value):
        if not isinstance(value, dict) or value.get("type") not in ("Polygon", "MultiPolygon"):
            raise serializers.ValidationError("geometry must be a GeoJSON Polygon or MultiPolygon.")
        return value

    def validate(self, attrs):
        attrs = imagery_from_shorthand(attrs, "image_uri")
        bbox = attrs.pop("bbox", None)
        geometry = attrs.get("geometry")
        if bool(bbox) == bool(geometry):
            raise serializers.ValidationError("Provide exactly one of 'bbox' or 'geometry'.")
        if bbox:
            west, south, east, north = bbox
            if west >= east or south >= north:
                raise serializers.ValidationError(
                    {"bbox": "bbox must satisfy west<east and south<north"}
                )
            attrs["geometry"] = {
                "type": "Polygon",
                "coordinates": [
                    [[west, south], [east, south], [east, north], [west, north], [west, south]]
                ],
            }
            area = shape(attrs["geometry"])
        else:
            try:
                area = shape(geometry)
            except (ValueError, KeyError, TypeError, GEOSException) as exc:
                raise serializers.ValidationError({"geometry": f"invalid geometry: {exc}"}) from exc
        field = "bbox" if bbox else "geometry"
        if area.is_empty:
            raise serializers.ValidationError({field: "The area is empty."})
        if not area.is_valid:
            raise serializers.ValidationError(
                {field: f"The area is not a valid polygon: {explain_validity(area)}."}
            )
        if not box(*_WEB_MERCATOR_BOUNDS).contains(area):
            west, south, east, north = _WEB_MERCATOR_BOUNDS
            raise serializers.ValidationError(
                {
                    field: f"The area must lie within longitude {west:g} to {east:g} "
                    f"and latitude {south:g} to {north:g}."
                }
            )
        zoom = attrs["zoom"]
        tile_count = bounding_box_tile_count(area, zoom)
        if tile_count > settings.MAP_REQUEST_MAX_TILES:
            raise serializers.ValidationError(
                {
                    field: f"The area covers {tile_count:,} tiles at zoom {zoom}, more than "
                    f"the {settings.MAP_REQUEST_MAX_TILES:,}-tile limit for a map request. "
                    "Use a smaller area or a lower zoom."
                }
            )
        return attrs


def presigned_output_urls(prediction: Prediction) -> dict[str, str]:
    from shared.storage import StoragePaths, presigned_get_url

    urls = {
        "geojson": presigned_get_url(StoragePaths.prediction_geojson_key(prediction.id)),
        "geoparquet": presigned_get_url(StoragePaths.prediction_geoparquet_key(prediction.id)),
    }
    if prediction.feature_count != 0:
        urls["pmtiles"] = presigned_get_url(StoragePaths.prediction_pmtiles_key(prediction.id))
    return urls


RESULT_INPUT_SALT = "prediction-result-input"


def result_input_url(prediction: Prediction) -> str:
    token = Signer(salt=RESULT_INPUT_SALT).sign(str(prediction.id)).rpartition(":")[2]
    base = settings.API_BASE_URL.rstrip("/")
    return f"{base}/predictions/{prediction.id}/result.geojson?token={token}"


PREDICTION_INPUT_MAX_BYTES = 10 * 1024 * 1024


def _reject_json_constant(name: str) -> None:
    raise ValueError(f"{name} is not valid JSON")


class PredictionPublishSerializer(ImageryLicenseSerializer):
    license = serializers.ChoiceField(
        choices=PUBLISH_LICENSES,
        required=False,
        help_text=(
            "SPDX id of the license of the published features: `CC-BY-4.0` by default. Features "
            "with shapes from OpenStreetMap can only be `ODbL-1.0`, their default."
        ),
    )
    note = serializers.CharField(
        required=False,
        allow_blank=True,
        default="",
        max_length=1000,
        help_text="What people should know before they use it; saved as the item's description.",
    )


class PredictionInputUploadSerializer(serializers.Serializer):
    file = serializers.FileField(
        help_text=(
            f"GeoJSON FeatureCollection, up to {PREDICTION_INPUT_MAX_BYTES // 2**20} MiB, sent as "
            "multipart/form-data."
        )
    )

    def validate_file(self, value) -> dict:
        if value.size > PREDICTION_INPUT_MAX_BYTES:
            raise serializers.ValidationError(
                f"file is larger than {PREDICTION_INPUT_MAX_BYTES // 2**20} MiB"
            )
        try:
            collection = json.loads(
                value.read().decode("utf-8-sig"), parse_constant=_reject_json_constant
            )
        except (RecursionError, ValueError) as exc:
            raise serializers.ValidationError("file is not valid JSON") from exc
        if (
            not isinstance(collection, dict)
            or collection.get("type") != "FeatureCollection"
            or not isinstance(collection.get("features"), list)
        ):
            raise serializers.ValidationError("file is not a GeoJSON FeatureCollection")
        for index, feature in enumerate(collection["features"]):
            if not isinstance(feature, dict) or feature.get("type") != "Feature":
                raise serializers.ValidationError(f"feature {index} is not a GeoJSON Feature")
            invalid = f"feature {index} doesn't have a valid GeoJSON geometry"
            if feature.get("geometry") is None:
                raise serializers.ValidationError(invalid)
            try:
                shape(feature["geometry"])
            except (ValueError, KeyError, TypeError, IndexError, ShapelyError) as exc:
                raise serializers.ValidationError(invalid) from exc
        return collection


class PredictionInputSerializer(serializers.Serializer):
    url = serializers.URLField(help_text="Public URL a model reads the uploaded GeoJSON from.")


class PredictionResultSerializer(serializers.Serializer):
    """Presigned URLs for each materialized output format."""

    geojson = serializers.URLField()
    geoparquet = serializers.URLField()
    pmtiles = serializers.URLField(
        required=False, help_text="Absent when the result has no features."
    )
    input_url = serializers.URLField(
        required=False,
        help_text=(
            "Stable GeoJSON link a model can read as an input; only for the owner and admins."
        ),
    )


def _without_token(url: str) -> str:
    parts = urlsplit(url)
    query = parse_qsl(parts.query, keep_blank_values=True)
    if not any(key == "token" for key, _ in query):
        return url
    kept = [(key, value) for key, value in query if key != "token"]
    return urlunsplit(parts._replace(query=urlencode(kept)))


class PredictionSerializer(OwnerOnlyErrorMixin, serializers.ModelSerializer):
    user = UserSerializer(read_only=True)
    category = serializers.CharField(
        read_only=True, allow_null=True, help_text="Category slug of the model that ran."
    )
    model_title = serializers.SerializerMethodField(
        help_text="Title of the model that ran, from its STAC item; null when STAC is unavailable."
    )
    star_count = serializers.IntegerField(read_only=True, default=0)
    is_starred = serializers.BooleanField(read_only=True, default=False)
    assets = serializers.SerializerMethodField()
    image_uri = serializers.SerializerMethodField(help_text="Imagery of the model's first input.")
    stage = serializers.ChoiceField(
        choices=PredictionStage.choices,
        read_only=True,
        allow_null=True,
        help_text="Where an unfinished map request is; null once it is finished.",
    )

    def get_model_title(self, obj: Prediction) -> str | None:
        return (self.context.get("model_titles") or {}).get(obj.local_model_stac_id)

    @extend_schema_field(OpenApiTypes.URI)
    def get_image_uri(self, obj: Prediction) -> str:
        return obj.primary_imagery

    @extend_schema_field(PredictionResultSerializer(allow_null=True))
    def get_assets(self, obj: Prediction) -> dict[str, str] | None:
        if not obj.results_ready:
            return None
        return presigned_output_urls(obj)

    def to_representation(self, instance: Prediction) -> dict:
        data = super().to_representation(instance)
        # A `*_uri` param can carry a result token, which only the owner and admins see.
        if not self.owner_or_admin(instance):
            data["params"] = {
                key: _without_token(value)
                if key.endswith("_uri") and isinstance(value, str)
                else value
                for key, value in data["params"].items()
            }
        return data

    class Meta:
        model = Prediction
        fields = [
            "id",
            "zenml_run_id",
            "local_model_stac_id",
            "model_name",
            "model_title",
            "category",
            "imagery",
            "image_uri",
            "geometry",
            "zoom",
            "tile_size",
            "params",
            "visibility",
            "description",
            "status",
            "stage",
            "error",
            "results_ready",
            "feature_count",
            "assets",
            "stac_id",
            "star_count",
            "is_starred",
            "is_pinned",
            "user",
            "submitted_at",
            "last_polled_at",
        ]
        read_only_fields = [
            "id",
            "zenml_run_id",
            "imagery",
            "tile_size",
            "model_name",
            "category",
            "status",
            "error",
            "results_ready",
            "feature_count",
            "assets",
            "visibility",
            "stac_id",
            "star_count",
            "is_starred",
            "is_pinned",
            "user",
            "submitted_at",
            "last_polled_at",
        ]

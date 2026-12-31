from typing import Any, cast

from drf_spectacular.utils import extend_schema_field
from rest_framework import serializers

from accounts.serializers import UserSerializer
from shared.integrations.stac import BASE_MODELS_COLLECTION, LOCAL_MODELS_COLLECTION
from shared.serializers import TMS_PLACEHOLDERS, StacFacetSerializer

from .models import BaseModel, Category, LocalModel


@extend_schema_field(str)
class CategoryDefaultModelField(serializers.RelatedField):
    """An active public sample of the category, by STAC item id (unique only per category)."""

    def to_representation(self, value: BaseModel) -> str:
        return str(value.stac_item_id)

    def to_internal_value(self, data: str) -> BaseModel:
        serializer = cast(serializers.Serializer, self.parent)
        instance = cast(Category | None, serializer.instance)
        slug = serializer.initial_data.get("slug", instance.slug if instance else None)
        rows = list(Category.default_model_candidates(slug).filter(stac_item_id=data)[:2])
        if not rows:
            raise serializers.ValidationError("Choose an active public sample from this category.")
        if len(rows) > 1:
            raise serializers.ValidationError("More than one model in this category has this id.")
        return rows[0]


class CategorySerializer(serializers.ModelSerializer):
    default_model = CategoryDefaultModelField(
        queryset=BaseModel.objects.all(), allow_null=True, required=False
    )

    class Meta:
        model = Category
        fields = [
            "id",
            "slug",
            "label",
            "description",
            "default_model",
            "created_at",
            "last_modified",
        ]
        read_only_fields = ["id", "created_at", "last_modified"]


class LocalModelSerializer(serializers.ModelSerializer):
    user = UserSerializer(read_only=True)
    category = serializers.SlugRelatedField(slug_field="slug", read_only=True)
    base_model = serializers.PrimaryKeyRelatedField(read_only=True)
    base_model_name = serializers.CharField(source="base_model.name", read_only=True)
    star_count = serializers.IntegerField(read_only=True, default=0)
    is_starred = serializers.BooleanField(read_only=True, default=False)
    run_count = serializers.IntegerField(read_only=True, default=0)
    map_request_count = serializers.IntegerField(read_only=True, default=0)
    user_count = serializers.IntegerField(read_only=True, default=0)
    feedback_count = serializers.IntegerField(read_only=True, default=0)
    stac = serializers.SerializerMethodField()

    class Meta:
        model = LocalModel
        fields = [
            "id",
            "name",
            "category",
            "base_model",
            "base_model_name",
            "stac_item_id",
            "status",
            "visibility",
            "is_pinned",
            "user",
            "star_count",
            "is_starred",
            "run_count",
            "prediction_runs",
            "map_request_count",
            "user_count",
            "feedback_count",
            "stac",
            "created_at",
            "last_modified",
        ]
        read_only_fields = [
            "id",
            "base_model",
            "base_model_name",
            "stac_item_id",
            "is_pinned",
            "user",
            "star_count",
            "is_starred",
            "run_count",
            "prediction_runs",
            "map_request_count",
            "user_count",
            "feedback_count",
            "stac",
            "created_at",
            "last_modified",
        ]

    @extend_schema_field(StacFacetSerializer(allow_null=True))
    def get_stac(self, obj: LocalModel) -> dict | None:
        items = self.context.get("stac_items_by_id") or {}
        return items.get((LOCAL_MODELS_COLLECTION, obj.stac_item_id))


class BaseModelSerializer(serializers.ModelSerializer):
    user = UserSerializer(read_only=True)
    category = serializers.SlugRelatedField(slug_field="slug", read_only=True)
    star_count = serializers.IntegerField(read_only=True, default=0)
    is_starred = serializers.BooleanField(read_only=True, default=False)
    map_request_count = serializers.IntegerField(read_only=True, default=0)
    user_count = serializers.IntegerField(read_only=True, default=0)
    feedback_count = serializers.IntegerField(read_only=True, default=0)
    local_model_count = serializers.IntegerField(read_only=True, default=0)
    stac = serializers.SerializerMethodField()

    class Meta:
        model = BaseModel
        fields = [
            "id",
            "name",
            "category",
            "stac_item_id",
            "status",
            "visibility",
            "is_pinned",
            "star_count",
            "is_starred",
            "prediction_runs",
            "map_request_count",
            "user_count",
            "feedback_count",
            "local_model_count",
            "error",
            "user",
            "stac",
            "created_at",
            "last_modified",
        ]
        read_only_fields = fields

    @extend_schema_field(StacFacetSerializer(allow_null=True))
    def get_stac(self, obj: BaseModel) -> dict | None:
        items = self.context.get("stac_items_by_id") or {}
        return items.get((BASE_MODELS_COLLECTION, obj.stac_item_id))


class BaseModelRegisterSerializer(serializers.Serializer):
    """Register from exactly one of an inline `stac_item` or a `stac_item_url` fetched once."""

    stac_item = serializers.JSONField(required=False)
    stac_item_url = serializers.URLField(required=False)
    inference_endpoint = serializers.URLField(required=False)
    category = serializers.SlugRelatedField(
        slug_field="slug",
        queryset=Category.objects.all(),
        required=False,
    )

    def validate_stac_item(self, value: object) -> dict[str, Any]:
        if not isinstance(value, dict):
            raise serializers.ValidationError("stac_item must be a JSON object.")
        item = cast("dict[str, Any]", value)
        properties = item.get("properties")
        name = (
            cast("dict[str, Any]", properties).get("mlm:name")
            if isinstance(properties, dict)
            else None
        )
        if not name:
            raise serializers.ValidationError("stac_item.properties['mlm:name'] is required.")
        return item

    def validate(self, attrs: dict[str, Any]) -> dict[str, Any]:
        if bool(attrs.get("stac_item")) == bool(attrs.get("stac_item_url")):
            raise serializers.ValidationError(
                "Provide exactly one of 'stac_item' or 'stac_item_url'."
            )
        return attrs


class PinSerializer(serializers.Serializer):
    is_pinned = serializers.BooleanField(default=True)


class ModelPinSerializer(PinSerializer):
    """Pin or unpin a model; `preview_imagery` (TMS template) and `preview_location` (GeoJSON
    Point) update the imagery, center and place of its STAC `fair:preview`."""

    preview_imagery = serializers.CharField(required=False)
    preview_location = serializers.JSONField(required=False)

    def validate_preview_imagery(self, value: str) -> str:
        if any(p not in value for p in TMS_PLACEHOLDERS):
            raise serializers.ValidationError(
                f"preview_imagery must contain placeholders: {', '.join(TMS_PLACEHOLDERS)}"
            )
        return value

    def validate_preview_location(self, value: object) -> dict[str, Any]:
        if not isinstance(value, dict):
            raise serializers.ValidationError("preview_location must be a GeoJSON Point.")
        location = cast("dict[str, Any]", value)
        if location.get("type") != "Point":
            raise serializers.ValidationError("preview_location must be a GeoJSON Point.")
        coordinates = location.get("coordinates")
        if not (isinstance(coordinates, list) and len(coordinates) == 2):
            raise serializers.ValidationError("Point coordinates must be [lon, lat].")
        return location


class ModelMetadataSerializer(serializers.Serializer):
    """Edit a published model's STAC metadata. Any supplied field is written to the
    item; the merged item is then re-validated against the fAIr schema before it is saved."""

    title = serializers.CharField(required=False)
    description = serializers.CharField(required=False)
    fair_preview = serializers.JSONField(required=False)

    def validate(self, attrs: dict[str, Any]) -> dict[str, Any]:
        if not attrs:
            raise serializers.ValidationError(
                "Provide at least one of: title, description, fair_preview."
            )
        return attrs


class StacPropertiesPatchSerializer(serializers.Serializer):
    """Admin patch of a published model's STAC item properties and assets.

    ``properties`` is shallow-merged onto the item's existing properties, so an
    admin can sync changed metadata or imagery from an updated source. The merged
    item is re-validated against the fAIr schema before it is written. Identity keys
    the database mirrors (``mlm:name``, ``fair:category``) are rejected, so the row
    and the STAC item cannot drift apart. ``stac_extensions`` lists schema URLs to add,
    so newly patched fields such as ``cube:variables`` are validated by their extension.
    ``assets`` merges fields onto each named asset, or adds it when it carries an ``href``.
    """

    _DENIED_KEYS = frozenset({"mlm:name", "fair:category", "fair:pinned"})
    # Validation fetches each listed schema, so only the official extension host is accepted.
    _EXTENSION_HOST = "https://stac-extensions.github.io/"

    properties = serializers.JSONField(required=False)
    assets = serializers.DictField(
        child=serializers.DictField(allow_empty=False), allow_empty=False, required=False
    )
    stac_extensions = serializers.ListField(
        child=serializers.URLField(), required=False, default=list
    )

    def validate_properties(self, value: object) -> dict[str, Any]:
        if not isinstance(value, dict) or not value:
            raise serializers.ValidationError("properties must be a non-empty JSON object.")
        properties = cast("dict[str, Any]", value)
        if denied := self._DENIED_KEYS & properties.keys():
            raise serializers.ValidationError(
                f"These identity keys cannot be patched here: {', '.join(sorted(denied))}."
            )
        return properties

    def validate(self, attrs: dict[str, Any]) -> dict[str, Any]:
        if "properties" not in attrs and "assets" not in attrs:
            raise serializers.ValidationError("Provide properties, assets, or both.")
        return attrs

    def validate_stac_extensions(self, value: list[str]) -> list[str]:
        if outside := [url for url in value if not url.startswith(self._EXTENSION_HOST)]:
            raise serializers.ValidationError(
                f"Only {self._EXTENSION_HOST} schemas can be added: {', '.join(outside)}."
            )
        return value


class PredictionRunSerializer(serializers.Serializer):
    stac_id = serializers.CharField(max_length=200)

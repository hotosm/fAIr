import json
from typing import Any

import pydantic
from django.db.models import Q
from drf_spectacular.contrib.rest_framework_gis import build_geo_schema
from drf_spectacular.utils import extend_schema_field
from rest_framework import serializers
from rest_framework_gis.fields import GeometryField
from rest_framework_gis.serializers import GeoFeatureModelSerializer

from accounts.permissions import is_admin
from accounts.serializers import UserSerializer
from modelregistry.models import BaseModel, LocalModel
from predictions.models import Prediction
from shared.enums import Visibility

from .models import Feedback

CONFIG_MAX_BYTES = 4096
BULK_MAX_MARKS = 500


class FeedbackConfig(pydantic.BaseModel):
    """Typed keys of a mark's config; other keys are kept as sent."""

    model_config = pydantic.ConfigDict(strict=True)

    prediction_id: int | None = None


class MarkRules:
    """Checks shared by single and bulk marks: a known model and a consistent config."""

    instance: Feedback | None
    context: dict

    def validate_stac_id(self, value: str) -> str:
        if not (
            BaseModel.objects.filter(stac_item_id=value).exists()
            or LocalModel.objects.filter(stac_item_id=value).exists()
        ):
            raise serializers.ValidationError(f"No model has the STAC item id {value!r}.")
        return value

    def validate_config(self, value: Any) -> dict:
        try:
            FeedbackConfig.model_validate(value)
        except pydantic.ValidationError as error:
            raise serializers.ValidationError(
                [f"{'.'.join(map(str, e['loc'])) or 'config'}: {e['msg']}" for e in error.errors()]
            ) from error
        size = len(json.dumps(value, separators=(",", ":"), ensure_ascii=False).encode())
        if size > CONFIG_MAX_BYTES:
            raise serializers.ValidationError(
                f"config must be at most {CONFIG_MAX_BYTES} bytes of JSON."
            )
        return value

    def validate(self, attrs: dict) -> dict:
        if "config" not in attrs and "stac_id" not in attrs:
            return attrs
        config = attrs.get("config", self.instance.config if self.instance else {})
        prediction_id = config.get("prediction_id")
        if prediction_id is None:
            return attrs
        user = self.context["request"].user
        predictions = Prediction.objects.filter(id=prediction_id)
        if not is_admin(user):
            predictions = predictions.filter(Q(user=user) | Q(visibility=Visibility.PUBLIC))
        prediction = predictions.first()
        if prediction is None:
            raise serializers.ValidationError(
                {"config": f"No map request {prediction_id} is visible to you."}
            )
        stac_id = attrs.get("stac_id", self.instance.stac_id if self.instance else None)
        if prediction.local_model_stac_id != stac_id:
            raise serializers.ValidationError(
                {"config": f"Map request {prediction_id} was made with another model."}
            )
        return attrs


class FeedbackSerializer(MarkRules, GeoFeatureModelSerializer):
    user = UserSerializer(read_only=True)

    class Meta:
        model = Feedback
        geo_field = "geom"
        id_field = False
        auto_bbox = False
        fields = [
            "id",
            "stac_id",
            "geom",
            "action",
            "comments",
            "config",
            "user",
            "created_at",
        ]
        read_only_fields = ["id", "user", "created_at"]
        extra_kwargs = {"comments": {"max_length": 1000}}


@extend_schema_field(build_geo_schema(Feedback._meta.get_field("geom")))
class MarkGeometryField(GeometryField):
    """A mark's GeoJSON geometry outside a model serializer, documented like Feedback.geom."""


class BulkFeedbackSerializer(MarkRules, serializers.Serializer):
    stac_id = serializers.CharField(max_length=200)
    action = serializers.ChoiceField(choices=Feedback.Action.choices)
    config = serializers.JSONField(default=dict)
    geometries = serializers.ListField(
        child=MarkGeometryField(), default=list, help_text="New marks, one per geometry."
    )
    ids = serializers.ListField(
        child=serializers.IntegerField(),
        default=list,
        help_text="Your existing marks on the same model to set to this action.",
    )

    def validate(self, attrs: dict) -> dict:
        attrs = super().validate(attrs)
        count = len(attrs["geometries"]) + len(set(attrs["ids"]))
        if not 1 <= count <= BULK_MAX_MARKS:
            raise serializers.ValidationError(
                f"Send between 1 and {BULK_MAX_MARKS} marks in one request."
            )
        return attrs

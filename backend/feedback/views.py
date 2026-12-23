import json

from django.db import transaction
from django.db.models import Q
from django_filters.rest_framework import CharFilter, DjangoFilterBackend, FilterSet
from drf_spectacular.utils import OpenApiExample, extend_schema, extend_schema_view
from rest_framework import status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework_gis.filters import InBBoxFilter

from accounts.permissions import IsOwnerOrAdminOrReadOnly, is_admin
from modelregistry.models import BaseModel, LocalModel
from modelregistry.usage import registered_model_name

from .models import Feedback
from .serializers import BulkFeedbackSerializer, FeedbackSerializer


class FeedbackFilter(FilterSet):
    config = CharFilter(
        method="filter_config",
        help_text=(
            "Marks whose config holds these keys and values, as a JSON object, "
            'e.g. {"prediction_id": 94}.'
        ),
    )

    class Meta:
        model = Feedback
        fields = ["stac_id", "action", "user"]

    def filter_config(self, queryset, name: str, value: str):
        try:
            wanted = json.loads(value)
        except json.JSONDecodeError as error:
            raise ValidationError({"config": f"Not valid JSON: {error.msg}."}) from error
        if not isinstance(wanted, dict):
            raise ValidationError({"config": "Must be a JSON object."})
        # Postgres jsonb refuses NaN, Infinity and NUL, which json.loads accepts.
        try:
            encoded = json.dumps(wanted, allow_nan=False)
        except ValueError as error:
            raise ValidationError({"config": "Numbers must be finite."}) from error
        if "\\u0000" in encoded:
            raise ValidationError({"config": "Must not hold NUL characters."})
        return queryset.filter(config__contains=wanted)


_CREATE_EXAMPLE = OpenApiExample(
    "Accept a predicted tree",
    value={
        "type": "Feature",
        "geometry": {"type": "Point", "coordinates": [-13.298, 8.494]},
        "properties": {
            "stac_id": "unet-tree-segmentation",
            "action": "accept",
            "comments": "",
            "config": {},
        },
    },
    request_only=True,
)
_BULK_EXAMPLE = OpenApiExample(
    "Accept two buildings on a map request",
    value={
        "stac_id": "unet-tree-segmentation",
        "action": "accept",
        "config": {"prediction_id": 94},
        "geometries": [
            {"type": "Point", "coordinates": [-13.298, 8.494]},
            {"type": "Point", "coordinates": [-13.297, 8.495]},
        ],
        "ids": [],
    },
    request_only=True,
)
_PATCH_EXAMPLE = OpenApiExample(
    "Change the mark to reject",
    value={"properties": {"action": "reject"}},
    request_only=True,
)


@extend_schema_view(
    list=extend_schema(
        description="List the caller's feedback and feedback on their models (admins see all)."
    ),
    create=extend_schema(
        description="Submit accept/reject feedback on a predicted feature.",
        examples=[_CREATE_EXAMPLE],
    ),
    retrieve=extend_schema(description="Retrieve one feedback entry by id."),
    update=extend_schema(description="Replace a feedback entry (author or admin only)."),
    partial_update=extend_schema(
        description="Patch a feedback entry (author or admin only).", examples=[_PATCH_EXAMPLE]
    ),
    destroy=extend_schema(description="Delete a feedback entry (author or admin only)."),
)
class FeedbackViewSet(viewsets.ModelViewSet):
    queryset = Feedback.objects.all()
    serializer_class = FeedbackSerializer
    permission_classes = [IsAuthenticated, IsOwnerOrAdminOrReadOnly]
    filter_backends = [DjangoFilterBackend, InBBoxFilter]
    filterset_class = FeedbackFilter
    bbox_filter_field = "geom"

    def get_queryset(self):
        user = self.request.user
        queryset = Feedback.objects.select_related("user")
        if is_admin(user):
            return queryset
        return queryset.filter(
            Q(user=user)
            | Q(stac_id__in=BaseModel.objects.filter(user=user).values("stac_item_id"))
            | Q(stac_id__in=LocalModel.objects.filter(user=user).values("stac_item_id"))
        )

    def perform_create(self, serializer) -> None:
        serializer.save(
            user=self.request.user,
            model_name=registered_model_name(serializer.validated_data["stac_id"]),
        )

    def perform_update(self, serializer) -> None:
        stac_id = serializer.validated_data.get("stac_id")
        if stac_id is None:
            serializer.save()
            return
        serializer.save(model_name=registered_model_name(stac_id))

    @extend_schema(
        request=BulkFeedbackSerializer,
        description=(
            "Mark many predicted features at once with one action: new marks from "
            "`geometries`, and your existing marks on the same model from `ids`."
        ),
        examples=[_BULK_EXAMPLE],
    )
    @action(detail=False, methods=["post"], url_path="bulk")
    def bulk(self, request) -> Response:
        serializer = BulkFeedbackSerializer(data=request.data, context={"request": request})
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        ids = set(data["ids"])
        existing = Feedback.objects.filter(id__in=ids, stac_id=data["stac_id"])
        if not is_admin(request.user):
            existing = existing.filter(user=request.user)
        model_name = registered_model_name(data["stac_id"])
        with transaction.atomic():
            updated = existing.update(action=data["action"])
            if updated != len(ids):
                raise ValidationError({"ids": "Each id must be one of your marks on this model."})
            created = Feedback.objects.bulk_create(
                Feedback(
                    stac_id=data["stac_id"],
                    model_name=model_name,
                    geom=geometry,
                    action=data["action"],
                    config=data["config"],
                    user=request.user,
                )
                for geometry in data["geometries"]
            )
        return Response(
            {"created": len(created), "updated": updated}, status=status.HTTP_201_CREATED
        )

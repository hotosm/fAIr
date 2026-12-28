from datetime import timedelta

from django.conf import settings
from django.utils import timezone
from drf_spectacular.utils import OpenApiExample, extend_schema, extend_schema_view
from rest_framework import viewsets
from rest_framework.exceptions import ValidationError
from rest_framework.permissions import IsAuthenticated

from accounts.permissions import IsOwnerOrAdmin, is_admin

from .models import UserState
from .serializers import UserStateSerializer, UserStateSummarySerializer

# Room for the request envelope around `state`.
BODY_OVERHEAD_BYTES = 1024

_STATE_EXAMPLE = OpenApiExample(
    "Save a past prediction for the profile",
    value={
        "state": {
            "type": "prediction",
            "prediction_id": 58,
            "name": "Banepa buildings",
            "model": {"id": "dinov3s-buildings", "title": "DINO Buildings"},
            "imagery": {
                "name": "Banepa drone survey",
                "url": "https://tiles.imagery.hotosm.org/raster/collections/openaerialmap/items/44e68faf-21f9-4bba-8d5d-8c75dfdcf524/WebMercatorQuad/tilejson.json?assets=visual",
            },
            "zoom": 19,
            "bbox": [85.5, 27.6, 85.52, 27.63],
        }
    },
    request_only=True,
)


@extend_schema_view(
    list=extend_schema(
        description=(
            "List the caller's saved states, newest first, without `state.prediction_history`; "
            "admins see every user's."
        ),
    ),
    create=extend_schema(
        description=(
            "Save a new state for the caller. `state` is any JSON value except null, "
            f"up to {settings.USER_STATE_MAX_BYTES} bytes. A state expires "
            f"{settings.USER_STATE_RETENTION_DAYS} days after its last save; this call deletes "
            "every user's expired states."
        ),
        examples=[_STATE_EXAMPLE],
    ),
    retrieve=extend_schema(description="Retrieve one of the caller's states."),
    partial_update=extend_schema(
        description="Update one of the caller's states.", examples=[_STATE_EXAMPLE]
    ),
    destroy=extend_schema(description="Delete one of the caller's states."),
)
@extend_schema(tags=["user-state"])
class UserStateViewSet(viewsets.ModelViewSet):
    """Users reach only their own rows (another user's pid is 404); admins reach every row."""

    serializer_class = UserStateSerializer
    permission_classes = [IsAuthenticated, IsOwnerOrAdmin]
    lookup_field = "pid"
    queryset = UserState.objects.none()
    http_method_names = ["get", "post", "patch", "delete", "head", "options"]

    def initial(self, request, *args, **kwargs) -> None:
        super().initial(request, *args, **kwargs)
        max_body_bytes = settings.USER_STATE_MAX_BYTES + BODY_OVERHEAD_BYTES
        if int(request.META.get("CONTENT_LENGTH") or 0) > max_body_bytes:
            raise ValidationError(f"Request body must be at most {max_body_bytes} bytes.")

    def get_serializer_class(self):
        if self.action == "list":
            return UserStateSummarySerializer
        return super().get_serializer_class()

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False):
            return UserState.objects.none()
        if is_admin(self.request.user):
            return UserState.objects.all()
        return UserState.objects.filter(user=self.request.user)

    def perform_create(self, serializer: UserStateSerializer) -> None:
        cutoff = timezone.now() - timedelta(days=settings.USER_STATE_RETENTION_DAYS)
        UserState.objects.filter(timestamp__lt=cutoff).delete()
        serializer.save(user=self.request.user)

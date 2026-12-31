from django.db import models
from django.db.models import OuterRef, Subquery, Value
from django.db.models.functions import Cast, Coalesce, Concat

from accounts.models import OsmUser
from modelregistry.models import BaseModel, LocalModel, Pinnable
from shared.chips import DOWNLOAD_STEP
from shared.enums import PipelineRunStatus, PredictionStage, Visibility
from shared.imagery import InputImagery
from shared.run_status import is_terminal

STAC_ID_PREFIX = "prediction-"


def _model_field(model: type[BaseModel] | type[LocalModel], field: str) -> Subquery:
    rows = model.objects.filter(stac_item_id=OuterRef("local_model_stac_id"))
    return Subquery(rows.values(field)[:1])


def _registered_model_field(field: str) -> Coalesce:
    """Local model wins when both registries hold the stac id."""
    return Coalesce(_model_field(LocalModel, field), _model_field(BaseModel, field))


class PredictionQuerySet(models.QuerySet):
    def with_model_details(self) -> "PredictionQuerySet":
        return self.annotate(
            category=_registered_model_field("category_id"),
        )

    def with_star_key(self) -> "PredictionQuerySet":
        return self.annotate(star_key=Concat(Value(STAC_ID_PREFIX), Cast("pk", models.CharField())))


class Prediction(InputImagery, Pinnable):
    zenml_run_id = models.CharField(max_length=64, unique=True, null=True, blank=True)
    local_model_stac_id = models.CharField(max_length=64)
    # Stable across a local model's versions, whose STAC item ids differ.
    model_name = models.CharField(max_length=200, blank=True, default="", db_index=True)
    geometry = models.JSONField()
    zoom = models.PositiveSmallIntegerField()
    tile_size = models.PositiveSmallIntegerField(
        null=True,
        blank=True,
        help_text="Tile width and height in pixels; null keeps the server's size.",
    )
    params = models.JSONField(default=dict, blank=True)
    visibility = models.CharField(
        max_length=20, choices=Visibility.choices, default=Visibility.PRIVATE, db_index=True
    )
    description = models.TextField(blank=True)
    status = models.CharField(
        max_length=20,
        choices=PipelineRunStatus.choices,
        default=PipelineRunStatus.SUBMITTED,
    )
    error = models.TextField(
        blank=True, help_text="Why the run failed; empty unless status is failed."
    )
    results_ready = models.BooleanField(default=False)
    post_run_attempts = models.PositiveSmallIntegerField(default=0)
    feature_count = models.PositiveIntegerField(
        null=True, blank=True, help_text="Features in the result; null until it is counted."
    )
    user = models.ForeignKey(
        OsmUser,
        to_field="osm_id",
        on_delete=models.CASCADE,
        related_name="predictions",
    )
    submitted_at = models.DateTimeField(auto_now_add=True)
    last_polled_at = models.DateTimeField(null=True, blank=True)
    current_step = models.CharField(
        max_length=100, blank=True, default="", help_text="The run's latest step at the last poll."
    )

    objects = PredictionQuerySet.as_manager()

    @property
    def stac_id(self) -> str:
        return f"{STAC_ID_PREFIX}{self.pk}"

    @property
    def is_finished(self) -> bool:
        """The run is over and, if it completed, its outputs are written."""
        completed = self.status == PipelineRunStatus.COMPLETED
        return is_terminal(self.status) and (self.results_ready or not completed)

    @property
    def stage(self) -> PredictionStage | None:
        if self.is_finished:
            return None
        if self.status == PipelineRunStatus.COMPLETED:
            return PredictionStage.WRITING_RESULTS
        if not (self.zenml_run_id and self.current_step):
            return PredictionStage.QUEUED
        if self.current_step == DOWNLOAD_STEP:
            return PredictionStage.DOWNLOADING_IMAGERY
        return PredictionStage.PREDICTING

    class Meta:
        indexes = [
            models.Index(fields=["local_model_stac_id"]),
            models.Index(fields=["status"]),
        ]
        constraints = [
            models.CheckConstraint(
                condition=models.Q(status__in=PipelineRunStatus.values),
                name="prediction_status_valid",
            ),
            models.CheckConstraint(
                condition=models.Q(visibility__in=Visibility.values),
                name="prediction_visibility_valid",
            ),
        ]
        ordering = ["-submitted_at"]

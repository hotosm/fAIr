from django.core.exceptions import ValidationError
from django.db import models

from accounts.models import OsmUser
from shared.enums import (
    BaseModelStatus,
    LocalModelStatus,
    Visibility,
)


class Category(models.Model):
    """Editable lookup of model domains (buildings, roads, ...) shared by base
    and local models"""

    slug = models.SlugField(max_length=50, unique=True)
    label = models.CharField(max_length=100)
    description = models.TextField(blank=True, default="")
    default_model = models.ForeignKey(
        "BaseModel",
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="default_for_categories",
    )
    created_at = models.DateTimeField(auto_now_add=True)
    last_modified = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["slug"]
        verbose_name_plural = "categories"

    def __str__(self) -> str:
        return self.slug

    @staticmethod
    def default_model_candidates(slug: str) -> "models.QuerySet[BaseModel]":
        """Base models that can be this category's default: its active public samples."""
        return BaseModel.objects.filter(
            category_id=slug,
            status=BaseModelStatus.ACTIVE,
            visibility=Visibility.PUBLIC,
            is_pinned=True,
        )

    def clean(self) -> None:
        candidates = Category.default_model_candidates(self.slug)
        if self.default_model and not candidates.filter(pk=self.default_model.pk).exists():
            raise ValidationError(
                {"default_model": "Choose an active public sample from this category."}
            )


class Pinnable(models.Model):
    """Curation flag for featuring a model"""

    is_pinned = models.BooleanField(default=False, db_index=True)

    class Meta:
        abstract = True


class LocalModel(Pinnable):
    # `name` is the chain key (= ZenML model_name = STAC mlm:name on every
    # version), NOT a STAC item id. A LocalModel is the family; each promote
    # creates a new STAC item under the same `mlm:name`. Per-version metadata
    # (title, description, assets) lives in STAC.

    # Module-level enum: a nested class body cannot see it from inside Meta.
    Status = LocalModelStatus

    name = models.CharField(max_length=200, unique=True)
    category = models.ForeignKey(
        Category,
        to_field="slug",
        on_delete=models.PROTECT,
        related_name="local_models",
        default="other",
    )
    base_model = models.ForeignKey(
        "BaseModel",
        on_delete=models.PROTECT,
        related_name="local_models",
    )
    # Active version's STAC item id (in the local-models collection). Set at
    # promote; the canonical id for STAC lookups and prediction submits.
    stac_item_id = models.CharField(max_length=64, blank=True, default="", db_index=True)
    # Try-now runs reported by the frontend; map requests are counted from predictions.
    prediction_runs = models.PositiveIntegerField(default=0, editable=False)
    status = models.CharField(
        max_length=20, choices=LocalModelStatus.choices, default=LocalModelStatus.ACTIVE
    )
    visibility = models.CharField(
        max_length=20, choices=Visibility.choices, default=Visibility.PRIVATE, db_index=True
    )
    user = models.ForeignKey(
        OsmUser,
        to_field="osm_id",
        on_delete=models.CASCADE,
        related_name="local_models",
    )
    created_at = models.DateTimeField(auto_now_add=True)
    last_modified = models.DateTimeField(auto_now=True)

    class Meta:
        indexes = [
            models.Index(fields=["status"]),
        ]
        constraints = [
            models.CheckConstraint(
                condition=models.Q(status__in=LocalModelStatus.values),
                name="localmodel_status_valid",
            ),
            models.CheckConstraint(
                condition=models.Q(visibility__in=Visibility.values),
                name="localmodel_visibility_valid",
            ),
        ]
        ordering = ["-created_at"]

    def __str__(self) -> str:
        return self.name


class BaseModel(Pinnable):
    Status = BaseModelStatus

    name = models.CharField(max_length=200, unique=True)
    category = models.ForeignKey(
        Category,
        to_field="slug",
        on_delete=models.PROTECT,
        related_name="base_models",
        default="other",
    )
    status = models.CharField(
        max_length=20,
        choices=BaseModelStatus.choices,
        default=BaseModelStatus.REGISTERING,
    )
    visibility = models.CharField(
        max_length=20, choices=Visibility.choices, default=Visibility.PUBLIC, db_index=True
    )
    stac_item_id = models.CharField(max_length=64, blank=True, default="", db_index=True)
    # Try-now runs reported by the frontend; map requests are counted from predictions.
    prediction_runs = models.PositiveIntegerField(default=0, editable=False)
    error = models.TextField(blank=True, default="")
    user = models.ForeignKey(
        OsmUser,
        to_field="osm_id",
        on_delete=models.CASCADE,
        related_name="base_models",
    )
    created_at = models.DateTimeField(auto_now_add=True)
    last_modified = models.DateTimeField(auto_now=True)

    class Meta:
        indexes = [
            models.Index(fields=["status"]),
        ]
        constraints = [
            models.CheckConstraint(
                condition=models.Q(status__in=BaseModelStatus.values),
                name="basemodel_status_valid",
            ),
            models.CheckConstraint(
                condition=models.Q(visibility__in=Visibility.values),
                name="basemodel_visibility_valid",
            ),
        ]
        ordering = ["-created_at"]

    def __str__(self) -> str:
        return self.name

    def save(self, *args, **kwargs) -> None:
        super().save(*args, **kwargs)
        update_fields = kwargs.get("update_fields")
        if update_fields is None or {"category", "status", "visibility", "is_pinned"} & set(
            update_fields
        ):
            # A default stays one only while it is an active public sample; re-registering keeps it.
            stale = Category.objects.filter(default_model=self)
            still_default = BaseModel.objects.filter(
                pk=self.pk,
                category_id=self.category_id,
                visibility=Visibility.PUBLIC,
                is_pinned=True,
                status__in=[BaseModelStatus.ACTIVE, BaseModelStatus.REGISTERING],
            ).exists()
            if still_default:
                stale = stale.exclude(slug=self.category_id)
            stale.update(default_model=None)

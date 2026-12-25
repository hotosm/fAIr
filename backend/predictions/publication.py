"""Published predictions have an item in the `predictions` STAC collection; private ones don't."""

from datetime import datetime
from typing import Any

import pyarrow.parquet as pq
import pystac
from django.conf import settings
from django.db import transaction
from fair.stac.builders import add_citation, add_imagery_item_links
from fair.stac.constants import (
    PARQUET_MEDIA_TYPE,
    PMTILES_MEDIA_TYPE,
    TABLE_SCHEMA,
    WEB_MAP_LINKS_SCHEMA,
)
from fair.stac.inputs import input_imagery_title
from rest_framework.exceptions import ValidationError
from shapely.geometry import shape
from upath import UPath

from shared.enums import Visibility
from shared.exceptions import ResourceInUseException
from shared.hashtags import hashtags, without_hashtags
from shared.imagery_license import require_imagery_license
from shared.integrations.stac import (
    BASE_MODELS_COLLECTION,
    FAIR_PINNED_PROPERTY,
    LOCAL_MODELS_COLLECTION,
    PREDICTIONS_COLLECTION,
    delete_item,
    get_item,
    item_exists,
    item_href,
    publish_item,
)
from shared.storage import StoragePaths

from .models import Prediction

DEFAULT_LICENSE = "CC-BY-4.0"
OSM_LICENSE = "ODbL-1.0"


def result_file_url(prediction: Prediction, extension: str) -> str:
    base = settings.API_BASE_URL.rstrip("/")
    return f"{base}/predictions/{prediction.id}/result.{extension}"


def _has_osm_shapes(prediction: Prediction) -> bool:
    with UPath(StoragePaths.prediction_geoparquet_uri(prediction.id)).open("rb") as file:
        parquet = pq.ParquetFile(file)
        if "osm_id" not in parquet.schema_arrow.names:
            return False
        ids = parquet.read(columns=["osm_id"])["osm_id"]
        return ids.null_count < len(ids)


def _license_for(prediction: Prediction, requested: str | None) -> str:
    if not _has_osm_shapes(prediction):
        return requested or DEFAULT_LICENSE
    if requested not in (None, OSM_LICENSE):
        raise ValidationError(
            {"license": f"The shapes come from OpenStreetMap, so the license is {OSM_LICENSE}."}
        )
    return OSM_LICENSE


def publish_prediction(
    prediction: Prediction,
    requested_license: str | None,
    note: str,
    imagery_license: str | None = None,
) -> None:
    """Make the prediction public and list it in STAC; a STAC failure keeps it private."""
    if not prediction.results_ready:
        raise ResourceInUseException(f"Prediction {prediction.id} has no result to publish yet.")
    item = _build_item(prediction, _license_for(prediction, requested_license), note)
    imagery: dict[str, str] = prediction.imagery  # type: ignore[assignment]
    require_imagery_license(item, "xyz", imagery, imagery_license)
    with transaction.atomic():
        prediction.visibility = Visibility.PUBLIC
        prediction.save(update_fields=["visibility"])
        publish_item(PREDICTIONS_COLLECTION, item)


@transaction.atomic
def unpublish_prediction(prediction: Prediction) -> None:
    """Make the prediction private and take it out of STAC; a STAC failure keeps it public."""
    prediction.visibility = Visibility.PRIVATE
    prediction.is_pinned = False
    prediction.save(update_fields=["visibility", "is_pinned"])
    delete_item(PREDICTIONS_COLLECTION, prediction.stac_id)


def _model_collection(model_stac_id: str) -> str | None:
    collections = (LOCAL_MODELS_COLLECTION, BASE_MODELS_COLLECTION)
    return next((name for name in collections if item_exists(name, model_stac_id)), None)


def _build_item(prediction: Prediction, license_id: str, note: str) -> pystac.Item:
    model_stac_id = str(prediction.local_model_stac_id)
    model_collection = _model_collection(model_stac_id)
    model = get_item(model_collection, model_stac_id) if model_collection else None
    title = model.properties.get("title") if model else None
    model_title = title or str(prediction.model_name)
    geometry: dict[str, Any] = prediction.geometry  # type: ignore[assignment]
    submitted_at: datetime = prediction.submitted_at  # type: ignore[assignment]
    description = str(prediction.description)
    item_title = without_hashtags(description) or f"Map request #{prediction.id}"
    item = pystac.Item(
        id=prediction.stac_id,
        geometry=geometry,
        bbox=list(shape(geometry).bounds),
        datetime=submitted_at,
        properties={
            "title": item_title,
            "description": note or f"Features detected by {model_title}.",
            "license": license_id,
            "providers": [prediction.user.stac_producer()],
            "keywords": [
                *(model.properties.get("keywords", []) if model else []),
                *hashtags(description),
            ],
            FAIR_PINNED_PROPERTY: prediction.is_pinned,
        },
        stac_extensions=[TABLE_SCHEMA, WEB_MAP_LINKS_SCHEMA],
    )
    page_url = f"{settings.FRONTEND_URL}/datasets/predictions/{prediction.id}"
    add_citation(item, submitted_at.year, item_title, page_url)
    item.add_asset(
        "features",
        pystac.Asset(
            href=result_file_url(prediction, "parquet"),
            media_type=PARQUET_MEDIA_TYPE,
            roles=["data"],
            title="Features (GeoParquet)",
            extra_fields={}
            if prediction.feature_count is None
            else {"table:row_count": prediction.feature_count},
        ),
    )
    item.add_asset(
        "features_geojson",
        pystac.Asset(
            href=result_file_url(prediction, "geojson"),
            media_type=pystac.MediaType.GEOJSON,
            roles=["data"],
            title="Features (GeoJSON)",
        ),
    )
    if prediction.feature_count != 0:
        pmtiles_url = result_file_url(prediction, "pmtiles")
        item.add_asset(
            "features_pmtiles",
            pystac.Asset(
                href=pmtiles_url,
                media_type=PMTILES_MEDIA_TYPE,
                roles=["overview"],
                title="Features (PMTiles)",
            ),
        )
        item.add_link(
            pystac.Link(
                rel="pmtiles",
                target=pmtiles_url,
                title="Features (PMTiles)",
                extra_fields={"pmtiles:layers": ["predictions"]},
            )
        )
    imagery: dict[str, str] = prediction.imagery  # type: ignore[assignment]
    for input_name, url in imagery.items():
        item.add_link(pystac.Link(rel="xyz", target=url, title=input_imagery_title(input_name)))
    if model_collection:
        item.add_link(
            pystac.Link(
                rel="derived_from",
                target=item_href(model_collection, model_stac_id),
                title=model_title,
            )
        )
    add_imagery_item_links(item, imagery)
    return item

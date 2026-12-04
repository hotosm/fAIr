from pathlib import Path
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from django.contrib.gis.geos import Polygon
from fair.datasets import MaterializedDataset
from rest_framework.test import APIClient

from accounts.models import OsmUser
from datasets.models import AOI, Dataset
from datasets.tasks import BuildCancelledError, _materialize_dataset_assets, build_dataset
from shared.enums import Visibility

BUILT = (
    MaterializedDataset(
        chips_dirs={"image": "s3://c/image"},
        labels_file="s3://c/labels",
        geometry={},
        bbox=[0, 0, 1, 1],
        label_properties=["building"],
        label_classes=[{"name": "building", "classes": ["yes"]}],
    ),
    {"labels_parquet": Path("/tmp/b/labels.parquet")},
)


@pytest.fixture
def building(user: OsmUser) -> Dataset:
    dataset = Dataset.objects.create(
        stac_id="banepa-abc123",
        title="Banepa",
        imagery={"image": "https://t.example/{z}/{x}/{y}"},
        primary_input="image",
        status=Dataset.Status.BUILDING,
        visibility=Visibility.PUBLIC,
        user=user,
    )
    polygon = Polygon(((85.5, 27.6), (85.5, 27.61), (85.51, 27.61), (85.51, 27.6), (85.5, 27.6)), srid=4326)
    AOI.objects.create(dataset=dataset, geom=polygon, user=user)
    return dataset


def _build(dataset: Dataset) -> None:
    build_dataset.call(
        dataset_id=dataset.id,
        description="buildings",
        label_tasks=["segmentation"],
        keywords=["building"],
        osm_tags={"building": ["*"]},
        label_type="vector",
        zoom=19,
        geometry_type="polygon",
    )


def _cancel(dataset: Dataset) -> None:
    Dataset.objects.filter(pk=dataset.pk).update(status=Dataset.Status.FAILED, error="Cancelled")


@patch("datasets.deletion.item_exists", return_value=False)
def test_owner_cancels_a_building_dataset_and_can_then_delete_it(mock_exists, client, building):
    response = client.post(f"/api/v1/datasets/{building.id}/cancel/")

    assert response.status_code == 200
    assert response.json()["status"] == "failed"
    building.refresh_from_db()
    assert building.error == "Cancelled"
    assert client.delete(f"/api/v1/datasets/{building.id}/").status_code == 204


def test_a_dataset_that_is_not_building_cannot_be_cancelled(client, building):
    Dataset.objects.filter(pk=building.pk).update(status=Dataset.Status.BUILT)

    response = client.post(f"/api/v1/datasets/{building.id}/cancel/")

    assert response.status_code == 409
    building.refresh_from_db()
    assert building.status == Dataset.Status.BUILT


def test_another_user_cannot_cancel_a_build(other_user, building):
    api = APIClient()
    api.force_authenticate(user=other_user)

    response = api.post(f"/api/v1/datasets/{building.id}/cancel/")

    assert response.status_code == 403
    building.refresh_from_db()
    assert building.status == Dataset.Status.BUILDING


@patch("datasets.tasks.for_user")
@patch("datasets.tasks._materialize_dataset_assets")
def test_a_build_cancelled_while_running_is_not_published(mock_materialize, mock_for_user, building):
    def cancel_then_finish(*args, **kwargs):
        _cancel(building)
        return BUILT

    mock_materialize.side_effect = cancel_then_finish

    _build(building)

    mock_for_user.return_value.register_dataset.assert_not_called()
    building.refresh_from_db()
    assert (building.status, building.error) == (Dataset.Status.FAILED, "Cancelled")


@patch("datasets.tasks.get_master_client")
@patch("datasets.tasks.invalidate_stac_cache")
@patch("modelregistry.tasks.mirror_stac_assets_task")
@patch("datasets.tasks.for_user")
@patch("datasets.tasks._materialize_dataset_assets", return_value=BUILT)
def test_a_cancel_during_publishing_removes_the_published_item(
    mock_materialize, mock_for_user, mock_mirror, mock_invalidate, mock_master, building
):
    def cancel_then_register(*args, **kwargs):
        _cancel(building)
        return building.stac_id

    mock_for_user.return_value.register_dataset.side_effect = cancel_then_register

    _build(building)

    mock_mirror.enqueue.assert_not_called()
    mock_master.return_value.delete_dataset.assert_called_once_with(building.stac_id)
    building.refresh_from_db()
    assert (building.status, building.error) == (Dataset.Status.FAILED, "Cancelled")


@patch("datasets.tasks._materialize_dataset_assets")
def test_a_build_cancelled_while_queued_downloads_nothing(mock_materialize, building):
    _cancel(building)

    _build(building)

    mock_materialize.assert_not_called()
    building.refresh_from_db()
    assert building.error == "Cancelled"


@patch("datasets.tasks.UPath", MagicMock())
@patch("datasets.tasks.upload_chips")
def test_a_build_cancelled_during_an_aoi_stops_before_its_labels(mock_upload, building):
    def cancel_while_downloading(*args):
        _cancel(building)
        return {"OAM-1-2-19.tif": Path("OAM-1-2-19.tif")}

    labels = AsyncMock(return_value={"features": []})
    with (
        patch("datasets.tasks._download_chips", side_effect=cancel_while_downloading),
        patch("geomltoolkits.downloader.osm.download_osm_data", labels),
        pytest.raises(BuildCancelledError),
    ):
        _materialize_dataset_assets(
            building,
            zoom=19,
            geometry_type="polygon",
            osm_tags={"building": ["*"]},
            labels_url=None,
            labels_file_uri=None,
            class_property="class",
            bundle_dir=Path("unused"),
            imagery_quality="high",
            tile_size=None,
        )

    labels.assert_not_called()


@patch("datasets.tasks.for_user")
@patch("datasets.tasks._materialize_dataset_assets", return_value=BUILT)
def test_a_build_past_the_timeout_fails(mock_materialize, mock_for_user, settings, building):
    settings.DATASET_BUILD_TIMEOUT = 0

    with pytest.raises(TimeoutError):
        _build(building)

    mock_materialize.assert_not_called()
    mock_for_user.return_value.register_dataset.assert_not_called()
    building.refresh_from_db()
    assert building.status == Dataset.Status.FAILED
    assert building.error.startswith("TimeoutError: Build ran longer than")

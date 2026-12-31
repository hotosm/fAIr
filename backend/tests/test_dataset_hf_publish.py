from datetime import UTC, datetime
from pathlib import Path
from unittest.mock import patch

import pystac
import pytest
from django.contrib.gis.geos import Polygon

from accounts.models import OsmUser
from datasets.models import AOI, Dataset
from datasets.tasks import build_dataset, publish_dataset_to_hf
from tests.test_dataset_cancel import BUILT

AOI_POLYGON = Polygon(
    ((85.5, 27.6), (85.5, 27.61), (85.51, 27.61), (85.51, 27.6), (85.5, 27.6)), srid=4326
)


@pytest.fixture
def hf_org(settings) -> str:
    settings.HF_DATASET_ORG = "hot-datasets"
    settings.HF_TOKEN = "hf-test-token"
    return settings.HF_DATASET_ORG


@pytest.fixture
def built(building: Dataset) -> Dataset:
    Dataset.objects.filter(pk=building.pk).update(status=Dataset.Status.BUILT)
    building.refresh_from_db()
    return building


@pytest.mark.usefixtures("licensed_imagery")
@patch("datasets.views.get_dataset", return_value=pystac.Item("d", None, None, datetime.now(UTC), {}))
@patch("datasets.views.publish_dataset_to_hf")
def test_an_admin_queues_a_built_dataset_for_publishing(mock_task, _, admin_client, built, hf_org):
    response = admin_client.post(f"/api/v1/datasets/{built.id}/publish-hf/")

    assert response.status_code == 202, response.content
    mock_task.enqueue.assert_called_once_with(dataset_id=built.id)


@patch("datasets.views.publish_dataset_to_hf")
def test_only_an_admin_can_publish(mock_task, client, built, hf_org):
    response = client.post(f"/api/v1/datasets/{built.id}/publish-hf/")

    assert response.status_code == 403
    mock_task.enqueue.assert_not_called()


@patch("datasets.views.publish_dataset_to_hf")
def test_a_dataset_that_is_not_built_is_refused(mock_task, admin_client, building, hf_org):
    response = admin_client.post(f"/api/v1/datasets/{building.id}/publish-hf/")

    assert response.status_code == 409
    mock_task.enqueue.assert_not_called()


@pytest.mark.parametrize(
    "change",
    [{"stac_id": "d" * 97}, {"imagery": {"post": "https://a/{z}/{x}/{y}", "pre": "https://b/{z}/{x}/{y}"}}],
    ids=["long-repo-name", "two-inputs"],
)
@patch("datasets.views.publish_dataset_to_hf")
def test_a_dataset_the_hub_cannot_take_is_refused(mock_task, admin_client, built, hf_org, change):
    Dataset.objects.filter(pk=built.pk).update(**change)

    response = admin_client.post(f"/api/v1/datasets/{built.id}/publish-hf/")

    assert response.status_code == 400
    mock_task.enqueue.assert_not_called()


@pytest.mark.parametrize("unset", ["HF_DATASET_ORG", "HF_TOKEN"])
@patch("datasets.views.publish_dataset_to_hf")
def test_publishing_is_refused_when_hugging_face_is_not_set_up(
    mock_task, admin_client, built, hf_org, settings, unset
):
    setattr(settings, unset, None)

    response = admin_client.post(f"/api/v1/datasets/{built.id}/publish-hf/")

    assert response.status_code == 400
    mock_task.enqueue.assert_not_called()


@pytest.fixture
def building(user: OsmUser) -> Dataset:
    dataset = Dataset.objects.create(
        stac_id="survey-abc123",
        title="Survey",
        imagery={"image": "https://t.example/{z}/{x}/{y}"},
        primary_input="image",
        status=Dataset.Status.BUILDING,
        user=user,
    )
    AOI.objects.create(dataset=dataset, geom=AOI_POLYGON, user=user)
    return dataset


def _run_build(dataset: Dataset, **options) -> None:
    build_dataset.call(
        dataset_id=dataset.id,
        description="survey",
        label_tasks=["segmentation"],
        keywords=["building"],
        labels_url="https://example.org/labels.geojson",
        label_type="vector",
        zoom=19,
        geometry_types=["polygon"],
        **options,
    )


@patch("datasets.tasks.invalidate_stac_cache")
@patch("modelregistry.tasks.mirror_stac_assets_task")
@patch("datasets.tasks.for_user")
@patch("datasets.tasks._materialize_dataset_assets", return_value=BUILT)
def test_a_build_of_own_labels_is_cc_by(
    mock_materialize, mock_for_user, mock_mirror, mock_invalidate, building
):
    mock_for_user.return_value.register_dataset.return_value = building.stac_id

    _run_build(building)

    params = mock_for_user.return_value.register_dataset.call_args.args[0]
    assert params.license_id == "CC-BY-4.0"
    building.refresh_from_db()
    assert building.status == Dataset.Status.BUILT


@patch("datasets.tasks.invalidate_stac_cache")
@patch("modelregistry.tasks.mirror_stac_assets_task")
@patch("datasets.tasks.for_user")
@patch("datasets.tasks._materialize_dataset_assets", return_value=BUILT)
def test_a_build_of_own_labels_takes_the_given_license(
    mock_materialize, mock_for_user, mock_mirror, mock_invalidate, building
):
    mock_for_user.return_value.register_dataset.return_value = building.stac_id

    _run_build(building, labels_license="CC0-1.0")

    assert mock_for_user.return_value.register_dataset.call_args.args[0].license_id == "CC0-1.0"


def _built_item(dataset: Dataset, tmp_path: Path) -> pystac.Item:
    item = pystac.Item(dataset.stac_id, None, None, datetime(2026, 1, 1, tzinfo=UTC), {})
    for key in ("labels_parquet", "tiles_parquet", "imagery_pmtiles", "labels_pmtiles"):
        (tmp_path / key).write_bytes(key.encode())
        item.add_asset(key, pystac.Asset(href=str(tmp_path / key)))
    return item


@patch("datasets.tasks.publish_item")
@patch("fair.hf.publish_dataset")
@patch("datasets.tasks.get_dataset")
def test_publishing_sends_the_bundle_to_a_repo_and_links_it_in_stac(
    mock_get, mock_publish, mock_publish_item, built, hf_org, tmp_path
):
    mock_get.return_value = _built_item(built, tmp_path)
    sent = {}

    def keep_bundle(item, bundle, repo_id, token):
        sent.update({key: path.read_bytes() for key, path in bundle.items()})
        return "https://huggingface.co/datasets/x"

    mock_publish.side_effect = keep_bundle

    publish_dataset_to_hf.call(dataset_id=built.id)
    publish_dataset_to_hf.call(dataset_id=built.id)

    mock_get.assert_called_with(built.stac_id)
    collection, item = mock_publish_item.call_args.args
    assert collection == "datasets"
    assert [link.target for link in item.get_links("alternate")] == [
        "https://huggingface.co/datasets/x"
    ]
    args, kwargs = mock_publish.call_args
    assert args[0] is mock_get.return_value
    assert args[2] == f"{hf_org}/{built.stac_id}"
    assert kwargs == {"token": "hf-test-token"}
    assert sent == {
        "labels_parquet": b"labels_parquet",
        "tiles_parquet": b"tiles_parquet",
        "imagery_pmtiles": b"imagery_pmtiles",
    }


@pytest.mark.parametrize(
    ("assets", "message"),
    [
        ({"labels_parquet": "x", "tiles_parquet": "x"}, "no labels_parquet, tiles_parquet, imagery_pmtiles"),
        (
            {key: "https://elsewhere.example/x" for key in ("labels_parquet", "tiles_parquet", "imagery_pmtiles")},
            "outside the bucket",
        ),
    ],
)
@patch("fair.hf.publish_dataset")
@patch("datasets.tasks.get_dataset")
def test_a_bundle_that_is_missing_or_outside_the_bucket_is_not_published(
    mock_get, mock_publish, built, hf_org, assets, message
):
    item = pystac.Item(built.stac_id, None, None, datetime(2026, 1, 1, tzinfo=UTC), {})
    for key, href in assets.items():
        item.add_asset(key, pystac.Asset(href=href))
    mock_get.return_value = item

    with pytest.raises(ValueError, match=message):
        publish_dataset_to_hf.call(dataset_id=built.id)

    mock_publish.assert_not_called()


@patch("fair.hf.publish_dataset")
def test_a_dataset_that_is_not_built_is_not_published(mock_publish, building, hf_org):
    with pytest.raises(Dataset.DoesNotExist):
        publish_dataset_to_hf.call(dataset_id=building.id)

    mock_publish.assert_not_called()

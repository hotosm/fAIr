import tomllib
from datetime import UTC, datetime, timedelta
from pathlib import Path
from unittest.mock import MagicMock, patch

import pystac
import pytest
from django.contrib.gis.geos import Polygon
from django.core.management import call_command
from rest_framework.test import APIClient

from accounts.models import OsmUser
from datasets.models import AOI, Dataset
from feedback.models import Feedback
from modelregistry.models import BaseModel, LocalModel
from notifications.models import Banner
from predictions.models import Prediction
from predictions.post_run import PredictionOutputError
from predictions.tasks import sync_prediction_status
from shared.enums import FeedbackAction, PipelineRunStatus
from stars.models import Star
from trainings.models import TrainingRunRef
from trainings.tasks import sync_training_status


@pytest.fixture
def aoi(db, user: OsmUser) -> AOI:
    polygon = Polygon(
        ((85.5, 27.6), (85.5, 27.61), (85.51, 27.61), (85.51, 27.6), (85.5, 27.6)),
        srid=4326,
    )
    return AOI.objects.create(geom=polygon, user=user)


@pytest.fixture
def registered_base_model(db, user: OsmUser):
    """A base model row, with its STAC lookup patched to an item that has a training runtime."""
    classes = [
        {"name": "background", "value": 0},
        {"name": "building", "value": 1, "fair:osm_tags": {"building": ["*"]}},
    ]
    item = pystac.Item(
        "unet-segmentation",
        None,
        None,
        datetime.now(UTC),
        {"mlm:output": [{"name": "mask", "classification:classes": classes}]},
    )
    item.add_asset("mlm:training", pystac.Asset("ghcr.io/hotosm/fair-models/unet:latest"))
    dataset_item = pystac.Item(
        "dataset",
        None,
        None,
        datetime.now(UTC),
        {
            "label:properties": ["building"],
            "label:classes": [{"name": "building", "classes": ["yes"]}],
        },
    )
    with (
        patch("trainings.views.get_base_model", return_value=item),
        patch("trainings.views.get_dataset", return_value=dataset_item),
    ):
        yield BaseModel.objects.create(
            name="unet-segmentation",
            stac_item_id="unet-segmentation",
            category_id="buildings",
            user=user,
        )


@pytest.fixture
def local_model(db, user: OsmUser, registered_base_model: BaseModel) -> LocalModel:
    return LocalModel.objects.create(
        name="my-finetuned",
        base_model=registered_base_model,
        stac_item_id="my-finetuned-v1",
        status=LocalModel.Status.ACTIVE,
        user=user,
    )


@pytest.fixture
def published_dataset(db, user: OsmUser) -> Dataset:
    return Dataset.objects.create(
        stac_id="ds-banepa",
        title="Banepa buildings",
        imagery={"image": "https://tiles.example/{z}/{x}/{y}.png"},
        primary_input="image",
        status=Dataset.Status.BUILT,
        user=user,
    )


@pytest.fixture
def training_ref(
    db, user: OsmUser, local_model: LocalModel, published_dataset: Dataset
) -> TrainingRunRef:
    return TrainingRunRef.objects.create(
        zenml_run_id="run-abc",
        local_model=local_model,
        base_model_stac_id="unet-segmentation",
        dataset=published_dataset,
        overrides={"epochs": 3},
        description="t1",
        user=user,
    )


@pytest.fixture
def prediction(db, user: OsmUser) -> Prediction:
    return Prediction.objects.create(
        zenml_run_id="pred-run-1",
        local_model_stac_id="3a0374bf-d73c-4b4d-b165-081ffa2a18ad",
        imagery={"image": "https://tiles.example/{z}/{x}/{y}.png"},
        primary_input="image",
        geometry={
            "type": "Polygon",
            "coordinates": [
                [[85.5, 27.6], [85.51, 27.6], [85.51, 27.61], [85.5, 27.61], [85.5, 27.6]]
            ],
        },
        zoom=19,
        params={},
        description="p1",
        status="completed",
        results_ready=True,
        user=user,
    )


def test_root_home_describes_api(anon_client):
    response = anon_client.get("/api/")
    assert response.status_code == 200
    body = response.json()
    assert body["name"] == "fAIr API"
    assert body["api_version"] == "v1"
    release = tomllib.loads((Path(__file__).resolve().parents[2] / ".cz.toml").read_text())
    assert body["app_version"] == release["tool"]["commitizen"]["version"]
    assert body["schema"] == "/api/schema/"
    assert body["docs"] == "/api/docs/"


def test_root_home_lists_the_loaded_fair_models_commits(anon_client, tmp_path, monkeypatch):
    revision = tmp_path / "REVISION"
    revision.write_text("1111111111111111111111111111111111111111\n2222222222222222222222222222222222222222\n")
    monkeypatch.setattr("config.urls.FAIR_MODELS_REVISION", revision)

    body = anon_client.get("/api/").json()

    assert body["fair_models_revisions"] == ["1" * 40, "2" * 40]


def test_root_home_lists_no_commits_outside_the_backend_image(anon_client, tmp_path, monkeypatch):
    monkeypatch.setattr("config.urls.FAIR_MODELS_REVISION", tmp_path / "REVISION")

    assert anon_client.get("/api/").json()["fair_models_revisions"] == []


@pytest.mark.django_db
def test_openapi_schema_is_served(anon_client):
    response = anon_client.get("/api/schema/")
    assert response.status_code == 200
    assert b"openapi" in response.content


def test_kpi_stats_returns_counts(anon_client, local_model, published_dataset, user):
    LocalModel.objects.create(
        name="archived", base_model=local_model.base_model, status=LocalModel.Status.ARCHIVED, user=user
    )
    geom = Polygon(((0, 0), (0, 1), (1, 1), (1, 0), (0, 0)), srid=4326)
    Feedback.objects.create(stac_id="s1", action=FeedbackAction.ACCEPT, geom=geom, user=user)
    Feedback.objects.create(stac_id="s2", action=FeedbackAction.REJECT, geom=geom, user=user)
    BaseModel.objects.create(
        name="active-buildings",
        stac_item_id="active-buildings",
        category_id="buildings",
        user=user,
        status=BaseModel.Status.ACTIVE,
        prediction_runs=5,
    )
    LocalModel.objects.filter(pk=local_model.pk).update(prediction_runs=2)
    Dataset.objects.create(
        stac_id="ds-draft",
        title="Draft",
        imagery={"image": "https://tiles.example/{z}/{x}/{y}.png"},
        primary_input="image",
        user=user,
    )
    for status in (PipelineRunStatus.COMPLETED, PipelineRunStatus.FAILED):
        Prediction.objects.create(
            local_model_stac_id="my-finetuned-v1",
            imagery={"image": "https://tile.example.com/{z}/{x}/{y}.png"},
            primary_input="image",
            geometry={},
            zoom=19,
            user=user,
            status=status,
        )

    response = anon_client.get("/api/v1/kpi/stats/")

    assert response.data == {
        "total_base_models": 1,
        "total_models_published": 1,
        "total_training_datasets": 1,
        "total_model_runs": 9,
        "total_registered_users": 1,
        "total_feedback_labels": 2,
        "total_accepted_predictions": 1,
    }


@pytest.mark.django_db
def test_swagger_ui_renders(anon_client):
    response = anon_client.get("/api/docs/")
    assert response.status_code == 200


@pytest.mark.django_db
def test_redoc_ui_renders(anon_client):
    response = anon_client.get("/api/redoc/")
    assert response.status_code == 200


def test_health_reports_dependency_status(anon_client, db):
    response = anon_client.get("/api/v1/health/")
    assert response.status_code == 200
    assert response.json()["postgresql"] is True


def test_health_reports_unreachable_stac_per_collection(anon_client, db, settings):
    settings.FAIR_STAC_API_URL = "http://127.0.0.1:9"
    settings.FAIR_ZENML_STORE_URL = "http://127.0.0.1:9"

    body = anon_client.get("/api/v1/health/").json()

    assert body["stac_api"] is False
    assert body["zenml"] is False
    assert body["stac_collections"] == {
        "base_models": False,
        "datasets": False,
        "local_models": False,
    }


def test_auth_status_returns_provider_and_authenticated_flag(anon_client, db):
    response = anon_client.get("/api/v1/auth/status/")
    assert response.status_code == 200
    body = response.json()
    assert body["auth_provider"] in ("dev", "hanko")
    assert body["authenticated"] is False


def test_aoi_create_returns_geojson_feature(client):
    payload = {
        "type": "Feature",
        "geometry": {
            "type": "Polygon",
            "coordinates": [[[0, 0], [0, 0.01], [0.01, 0.01], [0.01, 0], [0, 0]]],
        },
        "properties": {},
    }
    response = client.post("/api/v1/aois/", data=payload, format="json")
    assert response.status_code == 201, response.content
    body = response.json()
    assert body["type"] == "Feature"
    assert body["geometry"]["type"] == "Polygon"
    assert body["properties"]["user"]["username"] == "alice"


def test_aoi_list_paginates(client, aoi):
    response = client.get("/api/v1/aois/")
    assert response.status_code == 200
    body = response.json()
    assert body["count"] == 1
    assert body["results"]["type"] == "FeatureCollection"
    assert body["results"]["features"][0]["properties"]["id"] == aoi.id


def test_aoi_retrieve_returns_single_feature(client, aoi):
    response = client.get(f"/api/v1/aois/{aoi.id}/")
    assert response.status_code == 200
    body = response.json()
    assert body["type"] == "Feature"
    assert body["properties"]["id"] == aoi.id


def test_aoi_gpx_export_returns_xml(client, aoi):
    response = client.get(f"/api/v1/aois/gpx/{aoi.id}/")
    assert response.status_code == 200
    assert response["Content-Type"] == "application/xml"
    assert b"<gpx" in response.content


@patch("datasets.views.build_dataset")
def test_dataset_build_creates_record_and_enqueues(mock_task, client, aoi):
    payload = {
        "title": "Buildings Banepa",
        "description": "demo",
        "source_imagery": "https://tiles.example/{z}/{x}/{y}.png",
        "category": "buildings",
        "zoom": 19,
        "aoi_ids": [aoi.id],
        "label_tasks": ["semantic-segmentation"],
        "osm_tags": {"building": ["yes"]},
        "keywords": ["buildings"],
        "geometry_types": ["polygon"],
    }
    response = client.post("/api/v1/datasets/build/", data=payload, format="json")
    assert response.status_code == 202, response.content
    body = response.json()
    assert body["title"] == "Buildings Banepa"
    assert body["status"] == "building"
    # Temp stac_id is slug + random suffix to avoid unique-constraint
    # collisions when two datasets share a title; the build task overwrites
    # this with the published STAC id.
    assert body["stac_id"].startswith("buildings-banepa-")
    assert body["star_count"] == 0
    assert body["is_starred"] is False
    assert body["user"]["username"] == "alice"
    assert Dataset.objects.get(title="Buildings Banepa").category_id == "buildings"
    mock_task.enqueue.assert_called_once()
    enqueue_kwargs = mock_task.enqueue.call_args.kwargs
    assert enqueue_kwargs["geometry_types"] == ["polygon"]
    assert "feature_type" not in enqueue_kwargs


def test_dataset_list_paginates(client, published_dataset):
    response = client.get("/api/v1/datasets/")
    assert response.status_code == 200
    body = response.json()
    assert body["count"] == 1
    assert body["results"][0]["stac_id"] == "ds-banepa"


def test_dataset_retrieve_returns_record(client, published_dataset):
    response = client.get(f"/api/v1/datasets/{published_dataset.id}/")
    assert response.status_code == 200
    body = response.json()
    assert body["stac_id"] == "ds-banepa"
    assert body["title"] == "Banepa buildings"
    assert body["status"] == "built"
    # Pinning lives in STAC properties; default response (no expand) has no `stac` field set.
    assert body["stac"] is None


def test_dataset_pin_blocks_non_admin(client, published_dataset):
    response = client.patch(
        f"/api/v1/datasets/{published_dataset.id}/pin/",
        data={"is_pinned": True},
        format="json",
    )
    assert response.status_code == 403


@patch("datasets.views.set_item_property")
def test_dataset_pin_writes_fair_pinned_to_stac(mock_set, admin_client, published_dataset):
    mock_set.return_value = {
        "description": "demo",
        "datetime": None,
        "geometry": None,
        "assets": {},
        "properties": {"fair:pinned": True},
        "links": [],
    }
    response = admin_client.patch(
        f"/api/v1/datasets/{published_dataset.id}/pin/",
        data={"is_pinned": True},
        format="json",
    )
    assert response.status_code == 200
    mock_set.assert_called_once()
    args = mock_set.call_args.args
    assert args[0] == "datasets"  # collection
    assert args[1] == published_dataset.stac_id
    assert args[2] == "fair:pinned"
    assert args[3] is True


def test_local_model_list_counts_training_runs(client, training_ref):
    response = client.get("/api/v1/local-models/")
    assert response.status_code == 200
    body = response.json()
    assert body["count"] == 1
    assert body["results"][0]["name"] == "my-finetuned"
    assert body["results"][0]["run_count"] == 1


def test_local_model_retrieve_returns_record(client, local_model):
    response = client.get(f"/api/v1/local-models/{local_model.id}/")
    assert response.status_code == 200
    body = response.json()
    assert body["name"] == "my-finetuned"
    assert body["status"] == "active"
    assert body["visibility"] == "private"
    assert body["star_count"] == 0
    assert body["stac"] is None


def test_local_models_order_by_total_runs(client, local_model, user):
    popular = LocalModel.objects.create(
        name="popular", base_model=local_model.base_model, stac_item_id="popular", user=user
    )
    LocalModel.objects.filter(pk=popular.pk).update(prediction_runs=9)
    response = client.get("/api/v1/local-models/?ordering=-total_runs")
    assert response.status_code == 200
    assert [row["name"] for row in response.json()["results"]] == ["popular", "my-finetuned"]


def test_local_models_filter_by_is_pinned(admin_client, local_model, admin_user):
    base = local_model.base_model
    LocalModel.objects.create(
        name="pinned-one", base_model=base, stac_item_id="pinned-one", user=admin_user, is_pinned=True
    )
    response = admin_client.get("/api/v1/local-models/?is_pinned=true")
    assert response.status_code == 200
    names = {row["name"] for row in response.json()["results"]}
    assert names == {"pinned-one"}


def test_try_fair_local_model_list_inlines_published_pinned_models_only(client, user, local_model):
    base = local_model.base_model
    pinned_public = dict(base_model=base, status=LocalModel.Status.ACTIVE, visibility="public", is_pinned=True)
    LocalModel.objects.create(name="trees", stac_item_id="trees-v1", category_id="trees", user=user, **pinned_public)
    LocalModel.objects.create(name="roofs", stac_item_id="roofs-v1", category_id="buildings", user=user, **pinned_public)
    LocalModel.objects.create(name="draft", category_id="trees", user=user, **pinned_public)
    item = {"id": "trees-v1", "properties": {"title": "Trees"}}

    with patch("shared.stac_expand.bulk_get_cached_items", return_value={("local-models", "trees-v1"): item}) as fetch:
        body = client.get("/api/v1/local-models/?category=trees&is_pinned=true&expand=stac").json()

    assert [(row["name"], row["stac"]) for row in body["results"]] == [("trees", item)]
    fetch.assert_called_once_with([("local-models", "trees-v1")])


def test_local_models_of_an_archived_base_model_are_hidden_from_others(
    anon_client, client, user, other_user, local_model
):
    archived = BaseModel.objects.create(
        name="retired", stac_item_id="retired", category_id="buildings", user=user, status=BaseModel.Status.ARCHIVED
    )
    public = dict(visibility="public", is_pinned=True, user=user)
    LocalModel.objects.create(name="live", base_model=local_model.base_model, stac_item_id="live-v1", **public)
    orphan = LocalModel.objects.create(name="orphan", base_model=archived, stac_item_id="orphan-v1", **public)

    public_names = {row["name"] for row in anon_client.get("/api/v1/local-models/").json()["results"]}
    assert "live" in public_names
    assert "orphan" not in public_names
    assert anon_client.get(f"/api/v1/local-models/{orphan.pk}/").status_code == 404
    other = APIClient()
    other.force_authenticate(user=other_user)
    assert other.get(f"/api/v1/local-models/{orphan.pk}/").status_code == 404
    assert client.get(f"/api/v1/local-models/{orphan.pk}/").status_code == 200


@patch("trainings.views.item_exists", return_value=True)
@patch("trainings.views.submit_training")
def test_training_submit_creates_run_and_enqueues(
    mock_task, mock_item_exists, client, published_dataset, registered_base_model
):
    payload = {
        "base_model_stac_id": "unet-segmentation",
        "dataset_stac_id": published_dataset.stac_id,
        "model_name": "tuned-v1",
        "overrides": {"epochs": 3, "learning_rate": 0.001},
        "description": "First attempt",
    }
    response = client.post("/api/v1/trainings/submit/", data=payload, format="json")
    assert response.status_code == 202, response.content
    body = response.json()
    assert body["status"] == "submitted"
    assert body["zenml_run_id"] is None
    assert body["overrides"] == {"epochs": 3, "learning_rate": 0.001}
    assert body["description"] == "First attempt"
    assert body["base_model_stac_id"] == "unet-segmentation"
    run = TrainingRunRef.objects.get(local_model__name="tuned-v1")
    assert run.local_model.base_model_id == registered_base_model.id
    assert run.local_model.category_id == registered_base_model.category_id == "buildings"
    mock_task.enqueue.assert_called_once()


@patch("trainings.views.item_exists", return_value=True)
@patch("trainings.views.submit_training")
def test_training_submit_persists_title_on_run_ref(
    mock_task, mock_item_exists, client, published_dataset, registered_base_model
):
    response = client.post(
        "/api/v1/trainings/submit/",
        data={
            "base_model_stac_id": "unet-segmentation",
            "dataset_stac_id": published_dataset.stac_id,
            "model_name": "tuned-v2",
            "title": "March retrain, buildings",
        },
        format="json",
    )
    assert response.status_code == 202, response.content
    run = TrainingRunRef.objects.get(local_model__name="tuned-v2")
    assert run.title == "March retrain, buildings"
    assert response.json()["title"] == "March retrain, buildings"


@patch("trainings.views.item_exists", return_value=True)
@patch("trainings.views.submit_training")
def test_training_submit_dedupes_keywords(
    mock_task, mock_item_exists, client, published_dataset, registered_base_model
):
    response = client.post(
        "/api/v1/trainings/submit/",
        data={
            "base_model_stac_id": "unet-segmentation",
            "dataset_stac_id": published_dataset.stac_id,
            "model_name": "tuned-v4",
            "keywords": ["building", "high-resolution", "building", "march", "high-resolution"],
        },
        format="json",
    )
    assert response.status_code == 202, response.content
    run = TrainingRunRef.objects.get(local_model__name="tuned-v4")
    assert run.keywords == ["building", "high-resolution", "march"]


def test_training_submit_404s_when_base_model_not_registered(client, published_dataset):
    response = client.post(
        "/api/v1/trainings/submit/",
        data={
            "base_model_stac_id": "ghost-base",
            "dataset_stac_id": published_dataset.stac_id,
            "model_name": "x",
        },
        format="json",
    )
    assert response.status_code == 404
    assert "not a registered base model" in response.json()["error"]["details"]["detail"]


@patch("trainings.views.item_exists", return_value=True)
@patch("trainings.views.submit_training")
def test_training_submit_slugifies_model_name(
    mock_task, mock_item_exists, client, published_dataset, registered_base_model
):
    response = client.post(
        "/api/v1/trainings/submit/",
        data={
            "base_model_stac_id": "unet-segmentation",
            "dataset_stac_id": published_dataset.stac_id,
            "model_name": "Banepa  Buildings (v2)!",
        },
        format="json",
    )
    assert response.status_code == 202, response.content
    assert TrainingRunRef.objects.filter(local_model__name="banepa-buildings-v2").exists()


@patch("trainings.views.item_exists", return_value=True)
def test_training_submit_rejects_unslugifiable_model_name(
    mock_item_exists, client, published_dataset
):
    response = client.post(
        "/api/v1/trainings/submit/",
        data={
            "base_model_stac_id": "unet-segmentation",
            "dataset_stac_id": published_dataset.stac_id,
            "model_name": "!!!",
        },
        format="json",
    )
    assert response.status_code == 400


@patch("trainings.views.item_exists", return_value=True)
@patch("trainings.views.submit_training")
def test_training_submit_rejects_a_base_model_name_in_any_case(
    mock_task, mock_item_exists, client, published_dataset, registered_base_model
):
    BaseModel.objects.filter(pk=registered_base_model.pk).update(name="UNet-Segmentation")

    response = client.post(
        "/api/v1/trainings/submit/",
        data={
            "base_model_stac_id": "unet-segmentation",
            "dataset_stac_id": published_dataset.stac_id,
            "model_name": "UNet Segmentation",
        },
        format="json",
    )

    assert response.status_code == 400
    assert "is a base model name" in str(response.data)
    assert not LocalModel.objects.filter(name="unet-segmentation").exists()
    mock_task.enqueue.assert_not_called()


@patch("trainings.views.item_exists", return_value=True)
@patch("trainings.views.submit_training")
def test_training_submit_403s_when_model_owned_by_other_user(
    mock_task, mock_item_exists, client, published_dataset, registered_base_model, db
):
    # `client` fixture authenticates as `alice`; create a model owned by bob.
    bob = OsmUser.objects.create(osm_id=999, username="bob")
    LocalModel.objects.create(name="bobs-model", base_model=registered_base_model, user=bob)
    response = client.post(
        "/api/v1/trainings/submit/",
        data={
            "base_model_stac_id": "unet-segmentation",
            "dataset_stac_id": published_dataset.stac_id,
            "model_name": "bobs-model",
        },
        format="json",
    )
    assert response.status_code == 403
    assert "owned by another user" in response.json()["detail"]
    mock_task.enqueue.assert_not_called()


def test_training_list_paginates(client, training_ref):
    response = client.get("/api/v1/trainings/")
    assert response.status_code == 200
    body = response.json()
    assert body["count"] == 1
    assert body["results"][0]["zenml_run_id"] == "run-abc"


def test_training_retrieve_returns_record(client, training_ref):
    response = client.get(f"/api/v1/trainings/{training_ref.id}/")
    assert response.status_code == 200
    body = response.json()
    assert body["zenml_run_id"] == "run-abc"
    assert body["overrides"] == {"epochs": 3}
    assert body["status"] == "submitted"


@patch("trainings.views.get_run_status")
def test_training_run_status_polls_zenml(mock_status, client, training_ref):
    mock_status.return_value = "running"
    response = client.get("/api/v1/trainings/runs/run-abc/status/")
    assert response.status_code == 200
    assert response.json() == {
        "run_id": "run-abc",
        "status": "running",
        "is_terminal": False,
    }
    mock_status.assert_called_once_with("run-abc")


@patch("trainings.views.get_run_status")
def test_training_run_status_marks_terminal_for_completed(mock_status, client, training_ref):
    mock_status.return_value = "completed"
    response = client.get("/api/v1/trainings/runs/run-abc/status/")
    assert response.json()["is_terminal"] is True


@patch("shared.run_endpoints.fetch_run_logs")
def test_training_run_logs_default_returns_run_level(mock_fetch, client, training_ref):
    mock_fetch.return_value = [
        MagicMock(level="INFO", message="epoch 1 done", timestamp="2026-05-01T00:00:00Z")
    ]
    response = client.get("/api/v1/trainings/runs/run-abc/logs/?tail=10")
    assert response.status_code == 200
    assert response.json() == [
        {"level": "INFO", "message": "epoch 1 done", "timestamp": "2026-05-01T00:00:00Z"}
    ]
    mock_fetch.assert_called_once_with("run-abc", tail=10, since=None)


@patch("shared.run_endpoints.fetch_step_logs")
def test_training_step_logs_routes_to_step_when_param_present(mock_fetch, client, training_ref):
    mock_fetch.return_value = []
    response = client.get("/api/v1/trainings/runs/run-abc/logs/?step=train_model&tail=5")
    assert response.status_code == 200
    mock_fetch.assert_called_once_with("run-abc", "train_model", tail=5, since=None)


@patch("zenml.utils.run_utils.stop_run")
@patch("zenml.client.Client")
def test_training_run_cancel_stops_zenml_run_hard(mock_client_cls, mock_stop, client, training_ref):
    response = client.post("/api/v1/trainings/runs/run-abc/cancel/?graceful=true")
    assert response.status_code == 200
    assert response.json() == {"run_id": "run-abc", "status": "cancelled"}
    mock_stop.assert_called_once_with(
        mock_client_cls.return_value.get_pipeline_run.return_value, graceful=False
    )


@patch("zenml.utils.run_utils.stop_run")
@patch("zenml.client.Client")
def test_training_run_cancel_marks_it_cancelled(mock_client_cls, mock_stop, client, training_ref):
    mock_client_cls.return_value.get_pipeline_run.return_value = MagicMock()
    TrainingRunRef.objects.filter(pk=training_ref.pk).update(status="running")

    client.post("/api/v1/trainings/runs/run-abc/cancel/")

    training_ref.refresh_from_db()
    assert training_ref.status == "cancelled"


def test_training_run_status_403s_for_non_owner(other_user, training_ref):
    other = APIClient()
    other.force_authenticate(user=other_user)
    response = other.get(f"/api/v1/trainings/runs/{training_ref.zenml_run_id}/status/")
    assert response.status_code == 403


def test_training_run_status_404s_for_unknown_run(client):
    response = client.get("/api/v1/trainings/runs/no-such-run/status/")
    assert response.status_code == 404


def test_stac_producer_names_the_user_and_falls_back_to_the_osm_id():
    assert OsmUser(osm_id=5, username="mapper").stac_producer() == {"name": "mapper", "roles": ["producer"]}
    assert OsmUser(osm_id=5, username="").stac_producer() == {"name": "5", "roles": ["producer"]}


@patch("trainings.views.for_user")
def test_training_publish_publishes_local_model(mock_for_user, client, training_ref):
    training_ref.status = "completed"
    training_ref.save(update_fields=["status"])
    mock_for_user.return_value.promote.return_value = "local-model-id-xyz"
    response = client.post(
        f"/api/v1/trainings/{training_ref.id}/publish/",
        data={"description": "ready"},
        format="json",
    )
    assert response.status_code == 201
    assert response.json() == {"local_model_stac_id": "local-model-id-xyz"}
    training_ref.local_model.refresh_from_db()
    assert training_ref.local_model.stac_item_id == "local-model-id-xyz"
    mock_for_user.assert_called_once_with(str(training_ref.user.osm_id))
    mock_for_user.return_value.promote.assert_called_once_with(
        training_ref.local_model.name,
        base_model_id="unet-segmentation",
        dataset_id=training_ref.dataset.stac_id,
        description="ready",
        title=None,
        keywords=None,
        pipeline_run_id="run-abc",
        providers=[{"name": training_ref.user.username, "roles": ["producer"]}],
    )


@patch("trainings.views.for_user")
def test_training_publish_reports_a_run_that_cannot_be_published_as_a_conflict(
    mock_for_user, client, training_ref
):
    training_ref.status = "completed"
    training_ref.save(update_fields=["status"])
    mock_for_user.return_value.promote.side_effect = RuntimeError(
        "No 'split_info' artifact found for model v1"
    )

    previous_id = training_ref.local_model.stac_item_id

    response = client.post(f"/api/v1/trainings/{training_ref.id}/publish/", data={}, format="json")

    assert response.status_code == 409
    assert response.json()["detail"] == "This training run cannot be published."
    assert "split_info" not in response.content.decode()
    training_ref.local_model.refresh_from_db()
    assert training_ref.local_model.stac_item_id == previous_id


@patch("trainings.views.for_user")
def test_publishing_a_new_version_evicts_the_previous_version_from_the_stac_cache(
    mock_for_user, client, training_ref
):
    from django.core.cache import cache

    training_ref.status = "completed"
    training_ref.save(update_fields=["status"])
    training_ref.local_model.stac_item_id = "lm-previous"
    training_ref.local_model.save(update_fields=["stac_item_id"])
    cache.set("stac:local-models:lm-previous", {"properties": {"title": "old"}})
    mock_for_user.return_value.promote.return_value = "lm-new"

    response = client.post(f"/api/v1/trainings/{training_ref.id}/publish/", data={}, format="json")

    assert response.status_code == 201
    assert cache.get("stac:local-models:lm-previous") is None


@patch("trainings.views.for_user")
def test_training_publish_passes_title_when_provided(mock_for_user, client, training_ref):
    training_ref.status = "completed"
    training_ref.save(update_fields=["status"])
    mock_for_user.return_value.promote.return_value = "lm-1"
    response = client.post(
        f"/api/v1/trainings/{training_ref.id}/publish/",
        data={"description": "ready", "title": "Banepa buildings, March retrain"},
        format="json",
    )
    assert response.status_code == 201
    kwargs = mock_for_user.return_value.promote.call_args.kwargs
    assert kwargs["title"] == "Banepa buildings, March retrain"


@patch("trainings.views.for_user")
def test_training_publish_falls_back_to_run_ref_title(mock_for_user, client, training_ref):
    """Publish payload omits `title` -> chain picks up TrainingRunRef.title."""
    training_ref.status = "completed"
    training_ref.title = "Captured at submit time"
    training_ref.save(update_fields=["status", "title"])
    mock_for_user.return_value.promote.return_value = "lm-1"
    response = client.post(
        f"/api/v1/trainings/{training_ref.id}/publish/",
        data={"description": "ready"},
        format="json",
    )
    assert response.status_code == 201
    kwargs = mock_for_user.return_value.promote.call_args.kwargs
    assert kwargs["title"] == "Captured at submit time"


@patch("trainings.views.for_user")
def test_training_publish_passes_run_ref_keywords(mock_for_user, client, training_ref):
    """Keywords captured at submit -> passed to client.promote at publish."""
    training_ref.status = "completed"
    training_ref.keywords = ["high-resolution", "march-batch"]
    training_ref.save(update_fields=["status", "keywords"])
    mock_for_user.return_value.promote.return_value = "lm-1"
    response = client.post(
        f"/api/v1/trainings/{training_ref.id}/publish/",
        data={},
        format="json",
    )
    assert response.status_code == 201
    kwargs = mock_for_user.return_value.promote.call_args.kwargs
    assert kwargs["keywords"] == ["high-resolution", "march-batch"]


@patch("trainings.views.for_user")
def test_training_publish_409s_when_run_not_completed(mock_for_user, client, training_ref):
    response = client.post(
        f"/api/v1/trainings/{training_ref.id}/publish/",
        data={"description": "ready"},
        format="json",
    )
    assert response.status_code == 409
    mock_for_user.assert_not_called()


def _model_declaring_confidence_threshold() -> pystac.Item:
    item = pystac.Item("model", None, None, datetime.now(UTC), {})
    item.properties["mlm:input"] = [{"name": "image"}]
    item.properties["mlm:hyperparameters"] = {"inference.confidence_threshold": 0.5}
    item.properties["fair:hyperparameters_spec"] = [
        {"key": "confidence_threshold", "type": "float", "default": 0.5, "description": "score"}
    ]
    item.add_asset("mlm:training", pystac.Asset("ghcr.io/hotosm/fair-models/model:latest"))
    return item


@patch("predictions.views.get_item", return_value=_model_declaring_confidence_threshold())
@patch("predictions.views.item_exists", return_value=True)
@patch("predictions.views.submit_prediction")
def test_prediction_submit_creates_record_and_enqueues(
    mock_task, mock_item_exists, mock_get_item, client
):
    payload = {
        "model_stac_id": "3a0374bf-d73c-4b4d-b165-081ffa2a18ad",
        "image_uri": "https://tiles.example/{z}/{x}/{y}.png",
        "bbox": [85.5, 27.6, 85.51, 27.61],
        "zoom": 19,
        "params": {"confidence_threshold": 0.5},
        "description": "Banepa demo",
    }
    response = client.post("/api/v1/predictions/submit/", data=payload, format="json")
    assert response.status_code == 202, response.content
    body = response.json()
    assert body["local_model_stac_id"] == payload["model_stac_id"]
    assert body["geometry"]["type"] == "Polygon"
    assert body["zoom"] == 19
    assert body["status"] == "submitted"
    assert body["visibility"] == "private"
    # Pre-completion: assets are None (no files in S3 yet).
    assert body["assets"] is None
    mock_task.enqueue.assert_called_once()
    mock_item_exists.assert_called_once_with("local-models", "3a0374bf-d73c-4b4d-b165-081ffa2a18ad")


def test_prediction_assets_populated_when_completed(client, prediction):
    # Default fixture already has status="completed".
    response = client.get(f"/api/v1/predictions/{prediction.id}/")
    assert response.status_code == 200
    assets = response.json()["assets"]
    assert assets is not None
    assert "predictions.geojson" in assets["geojson"]
    assert "predictions.parquet" in assets["geoparquet"]
    assert "predictions.pmtiles" in assets["pmtiles"]


def test_prediction_assets_are_none_when_outputs_not_ready(client, prediction):
    # Pipeline can be "completed" before post-process has actually written
    # outputs; assets must stay None until results_ready flips so consumers
    # never see presigned URLs that resolve to missing S3 objects.
    prediction.results_ready = False
    prediction.save(update_fields=["results_ready"])
    response = client.get(f"/api/v1/predictions/{prediction.id}/")
    assert response.status_code == 200
    assert response.json()["assets"] is None


def test_dataset_assets_populated_when_published(client, published_dataset):
    response = client.get(f"/api/v1/datasets/{published_dataset.id}/")
    assert response.status_code == 200
    assets = response.json()["assets"]
    assert assets is not None
    assert "datasets/ds-banepa/chips" in assets["chips"]["image"]
    assert "datasets/ds-banepa/labels/labels.geojson" in assets["labels"]


def test_dataset_assets_are_none_when_not_published(client, aoi, db):
    draft = Dataset.objects.create(
        stac_id="ds-draft",
        title="Drafty",
        imagery={"image": "https://tiles.example/{z}/{x}/{y}.png"},
        primary_input="image",
        status=Dataset.Status.BUILDING,
        user=aoi.user,
    )
    response = client.get(f"/api/v1/datasets/{draft.id}/")
    assert response.status_code == 200
    assert response.json()["assets"] is None


def test_prediction_submit_rejects_inverted_bbox(client):
    response = client.post(
        "/api/v1/predictions/submit/",
        data={
            "model_stac_id": "3a0374bf-d73c-4b4d-b165-081ffa2a18ad",
            "image_uri": "https://tiles.example/{z}/{x}/{y}.png",
            "bbox": [85.51, 27.61, 85.5, 27.6],
            "zoom": 19,
        },
        format="json",
    )
    assert response.status_code == 400


def test_prediction_retrieve_returns_record(client, prediction):
    response = client.get(f"/api/v1/predictions/{prediction.id}/")
    assert response.status_code == 200
    body = response.json()
    assert body["zenml_run_id"] == "pred-run-1"
    assert body["status"] == "completed"
    assert body["geometry"]["type"] == "Polygon"


def test_prediction_list_is_newest_first_and_filters_by_owner(client, user, other_user):
    older = _completed_prediction(user, "rid-a")
    others = _completed_prediction(other_user, "rid-b")
    Prediction.objects.filter(pk=others.pk).update(visibility="public")
    newer = _completed_prediction(user, "rid-c")

    everything = client.get("/api/v1/predictions/").json()
    mine = client.get(f"/api/v1/predictions/?user={user.osm_id}&limit=1").json()

    assert [row["id"] for row in everything["results"]] == [newer.id, others.id, older.id]
    assert (mine["count"], mine["results"][0]["id"], mine["next"] is not None) == (2, newer.id, True)


@patch("predictions.views.submit_prediction")
def test_anonymous_prediction_submit_is_refused(mock_task, anon_client, db):
    payload = {"model_stac_id": "m", "image_uri": "https://tiles.example/{z}/{x}/{y}.png", "bbox": [0, 0, 1, 1], "zoom": 19}

    response = anon_client.post("/api/v1/predictions/submit/", payload, format="json")

    assert response.status_code == 401
    assert not Prediction.objects.exists()
    mock_task.enqueue.assert_not_called()


@patch("zenml.utils.run_utils.stop_run")
@patch("zenml.client.Client")
def test_prediction_run_cancel_stops_zenml_run(mock_client_cls, mock_stop, client, prediction):
    mock_client_cls.return_value.get_pipeline_run.return_value = MagicMock()
    Prediction.objects.filter(pk=prediction.pk).update(status="running", results_ready=False)
    response = client.post("/api/v1/predictions/runs/pred-run-1/cancel/")
    assert response.status_code == 200
    assert response.json()["status"] == "cancelled"
    mock_stop.assert_called_once()


@pytest.mark.django_db(transaction=True, serialized_rollback=True)
@patch("predictions.tasks.remove_dir")
@patch("zenml.utils.run_utils.stop_run")
@patch("zenml.client.Client")
def test_prediction_run_cancel_marks_it_cancelled_and_removes_its_input_tiles(
    mock_client_cls, mock_stop, mock_remove, client, prediction
):
    mock_client_cls.return_value.get_pipeline_run.return_value = MagicMock()
    Prediction.objects.filter(pk=prediction.pk).update(status="running", results_ready=False)

    client.post("/api/v1/predictions/runs/pred-run-1/cancel/")
    call_command("db_worker", batch=True, no_startup_delay=True, interval=0)

    prediction.refresh_from_db()
    assert prediction.status == "cancelled"
    mock_remove.assert_called_once()


@patch("zenml.utils.run_utils.stop_run")
@patch("zenml.client.Client")
def test_prediction_run_cancel_leaves_a_run_that_already_failed_as_failed(
    mock_client_cls, mock_stop, client, prediction
):
    mock_client_cls.return_value.get_pipeline_run.return_value = MagicMock()
    Prediction.objects.filter(pk=prediction.pk).update(status="failed", results_ready=False)

    with patch("predictions.views.delete_prediction_input_tiles") as delete_tiles:
        response = client.post("/api/v1/predictions/runs/pred-run-1/cancel/")

    prediction.refresh_from_db()
    assert prediction.status == "failed"
    assert response.json()["status"] == "failed"
    delete_tiles.enqueue.assert_not_called()


@pytest.mark.usefixtures("write_result", "licensed_imagery")
@patch("shared.integrations.stac._backend")
def test_prediction_publish_toggle_round_trip(mock_backend, client, prediction):
    mock_backend.return_value.item_exists.return_value = False
    published = client.post(f"/api/v1/predictions/{prediction.id}/publish/")
    unpublished = client.post(f"/api/v1/predictions/{prediction.id}/unpublish/")

    assert published.json()["visibility"] == "public"
    assert unpublished.json()["visibility"] == "private"


def test_prediction_publish_hidden_from_non_owner(other_user, prediction):
    other_client = APIClient()
    other_client.force_authenticate(user=other_user)
    response = other_client.post(f"/api/v1/predictions/{prediction.id}/publish/")
    assert response.status_code == 404


def test_anon_can_read_public_prediction(anon_client, prediction):
    prediction.visibility = "public"
    prediction.save(update_fields=["visibility"])
    response = anon_client.get(f"/api/v1/predictions/{prediction.id}/")
    assert response.status_code == 200
    assert response.json()["visibility"] == "public"


def test_anon_404s_on_private_prediction(anon_client, prediction):
    response = anon_client.get(f"/api/v1/predictions/{prediction.id}/")
    assert response.status_code == 404


@pytest.mark.parametrize(
    ("api_client", "expected_status"),
    [("anon_client", 401), ("client", 405), ("admin_client", 405)],
)
def test_banner_create_is_refused_through_the_api(request, db, api_client, expected_status):
    response = request.getfixturevalue(api_client).post(
        "/api/v1/banners/",
        data={"message": "hello mappers", "start_date": "2026-01-01T00:00:00Z"},
        format="json",
    )
    assert response.status_code == expected_status
    assert not Banner.objects.exists()


def test_banner_list_returns_only_running_banners(anon_client, db):
    now = datetime.now(UTC)
    Banner.objects.create(message="running")
    Banner.objects.create(message="ended", start_date=now - timedelta(days=2), end_date=now - timedelta(days=1))
    Banner.objects.create(message="upcoming", start_date=now + timedelta(days=1))

    body = anon_client.get("/api/v1/banners/").json()

    assert [banner["message"] for banner in body["results"]] == ["running"]


@pytest.mark.parametrize(
    ("method", "path"),
    [
        ("get", "/api/v1/workspace/?prefix="),
        ("get", "/api/v1/workspace/url/?key=x"),
        ("get", "/api/v1/notifications/me/"),
        ("get", "/api/v1/public-predictions/"),
        ("get", "/api/v1/pinned-models/"),
    ],
)
def test_removed_routes_are_gone(client, method, path):
    assert getattr(client, method)(path).status_code == 404


@pytest.mark.parametrize(
    ("method", "path"),
    [
        ("post", "/api/v1/predictions/{prediction_id}/mapswipe/"),
        ("get", "/api/v1/predictions/runs/{run_id}/status/"),
        ("get", "/api/v1/predictions/runs/{run_id}/logs/"),
        ("get", "/api/v1/local-models/{local_model_id}/runs/"),
        ("patch", "/api/v1/local-models/{local_model_id}/pin/"),
    ],
)
def test_removed_detail_actions_are_gone(admin_client, prediction, local_model, method, path):
    url = path.format(
        prediction_id=prediction.id, run_id=prediction.zenml_run_id, local_model_id=local_model.id
    )
    assert getattr(admin_client, method)(url).status_code == 404


def test_stars_get_for_unstarred_item(client):
    response = client.get("/api/v1/stars/?target_id=model-abc")
    assert response.status_code == 200
    assert response.json() == {"target_id": "model-abc", "count": 0, "starred": False}


def test_stars_post_creates_star(client):
    response = client.post("/api/v1/stars/?target_id=model-abc")
    assert response.status_code == 201
    assert response.json() == {
        "target_id": "model-abc",
        "starred": True,
        "count": 1,
        "created": True,
    }


def test_stars_post_is_idempotent(client):
    client.post("/api/v1/stars/?target_id=model-abc")
    response = client.post("/api/v1/stars/?target_id=model-abc")
    assert response.status_code == 200
    assert response.json()["created"] is False


def test_stars_delete_removes_star(client):
    client.post("/api/v1/stars/?target_id=model-abc")
    response = client.delete("/api/v1/stars/?target_id=model-abc")
    assert response.status_code == 204


def test_stars_anonymous_cannot_star(anon_client, db):
    response = anon_client.post("/api/v1/stars/?target_id=model-anon")
    assert response.status_code == 401
    assert not Star.objects.exists()


def test_stars_anonymous_sees_count_but_not_starred(client, anon_client):
    client.post("/api/v1/stars/?target_id=model-abc")
    response = anon_client.get("/api/v1/stars/?target_id=model-abc")
    assert response.json() == {"target_id": "model-abc", "count": 1, "starred": False}


def test_stars_400s_without_target_id(client):
    response = client.get("/api/v1/stars/")
    assert response.status_code == 400


# ---------------------------------------------------------------------------
# sync_prediction_status: post-run is gated by results_ready, not status,
# so a manual /run_status/ that flips status to "completed" cannot
# bypass post-process. The poller re-runs post_process_prediction until
# results_ready is True, even if status is already terminal.
# ---------------------------------------------------------------------------


@patch("predictions.tasks.remove_dir")
@patch("predictions.tasks.post_process_prediction")
@patch("predictions.tasks.get_run_status")
def test_sync_prediction_runs_post_process_when_status_jumps_to_completed(
    mock_get_status, mock_post_run, mock_remove, db, user
):
    from predictions.tasks import sync_prediction_status

    # Simulates a prior manual /run_status/ call having set status to
    # "completed" before the poller saw the run finish. Without the
    # results_ready guard the poller used to early-return on is_terminal and
    # skip post_run forever.
    p = Prediction.objects.create(
        zenml_run_id="rid-1",
        local_model_stac_id="m-uuid",
        imagery={"image": "https://t/{z}/{x}/{y}.png"},
        primary_input="image",
        geometry={"type": "Polygon", "coordinates": [[[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]]]},
        zoom=19,
        status="completed",
        results_ready=False,
        user=user,
    )
    mock_get_status.return_value = "completed"
    mock_post_run.return_value = 2

    sync_prediction_status.func(prediction_id=p.id)

    mock_post_run.assert_called_once()
    p.refresh_from_db()
    assert p.results_ready is True
    assert p.feature_count == 2


@patch("predictions.tasks.post_process_prediction")
@patch("predictions.tasks.get_run_status")
def test_sync_prediction_skips_post_process_when_already_ready(
    mock_get_status, mock_post_run, db, user
):
    from predictions.tasks import sync_prediction_status

    p = Prediction.objects.create(
        zenml_run_id="rid-2",
        local_model_stac_id="m-uuid",
        imagery={"image": "https://t/{z}/{x}/{y}.png"},
        primary_input="image",
        geometry={"type": "Polygon", "coordinates": [[[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]]]},
        zoom=19,
        status="completed",
        results_ready=True,
        user=user,
    )

    sync_prediction_status.func(prediction_id=p.id)

    mock_post_run.assert_not_called()
    mock_get_status.assert_not_called()


def _completed_prediction(user, run_id: str) -> Prediction:
    return Prediction.objects.create(
        zenml_run_id=run_id,
        local_model_stac_id="m-uuid",
        imagery={"image": "https://t/{z}/{x}/{y}.png"},
        primary_input="image",
        geometry={"type": "Polygon", "coordinates": [[[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]]]},
        zoom=19,
        status="completed",
        results_ready=False,
        user=user,
    )


@pytest.mark.parametrize(
    ("found_in", "expected_collection"),
    [([True], "local-models"), ([False, True], "base-models")],
)
@patch("predictions.post_run.UPath")
@patch("predictions.post_run.get_item")
@patch("predictions.post_run._load_geojson", return_value={"type": "FeatureCollection"})
@patch(
    "fair.stac.validators.validate_predictions_geojson",
    return_value=["features[0].properties missing declared variable 'class'"],
)
def test_post_process_rejects_predictions_not_matching_model_item(
    mock_validate, mock_load, mock_get_item, mock_remove, found_in, expected_collection, db, user
):
    from predictions.post_run import post_process_prediction

    with (
        patch("predictions.post_run.item_exists", side_effect=found_in),
        pytest.raises(PredictionOutputError, match="1 prediction errors"),
    ):
        post_process_prediction(_completed_prediction(user, "rid-3"))

    mock_get_item.assert_called_once_with(expected_collection, "m-uuid")
    mock_remove.assert_not_called()


@patch("predictions.post_run._load_geojson", return_value={"type": "FeatureCollection"})
@patch("predictions.post_run.item_exists", return_value=False)
def test_post_process_rejects_model_missing_from_stac(mock_exists, mock_load, db, user):
    from predictions.post_run import post_process_prediction

    with pytest.raises(PredictionOutputError, match="not found in STAC"):
        post_process_prediction(_completed_prediction(user, "rid-5"))


@patch("predictions.tasks.remove_dir")
@patch("predictions.tasks.post_process_prediction", side_effect=PredictionOutputError("mismatch"))
@patch("predictions.tasks.get_run_status", return_value="completed")
def test_sync_prediction_fails_prediction_on_rejected_outputs(
    mock_get_status, mock_post_run, mock_remove, db, user
):
    from predictions.tasks import sync_prediction_status

    prediction = _completed_prediction(user, "rid-4")

    sync_prediction_status.func(prediction_id=prediction.id)
    sync_prediction_status.func(prediction_id=prediction.id)

    prediction.refresh_from_db()
    assert prediction.status == "failed"
    assert prediction.results_ready is False
    assert mock_get_status.call_count == 1
    assert mock_remove.call_count == 1


@patch("predictions.tasks.remove_dir")
@patch("predictions.tasks.post_process_prediction", side_effect=RuntimeError("bucket timeout"))
@patch("predictions.tasks.get_run_status", return_value="completed")
def test_sync_prediction_keeps_input_tiles_when_post_processing_is_retried(
    mock_get_status, mock_post_run, mock_remove, db, user
):
    from predictions.tasks import sync_prediction_status

    with pytest.raises(RuntimeError):
        sync_prediction_status.func(prediction_id=_completed_prediction(user, "rid-7").id)

    mock_remove.assert_not_called()


@pytest.mark.parametrize(
    ("status", "flag", "deleted"),
    [("completed", True, True), ("failed", True, True), ("running", True, False), ("completed", False, False)],
)
@patch("predictions.tasks.latest_step_name", return_value="run_inference")
@patch("predictions.tasks.run_failure_reason", return_value="boom")
@patch("predictions.tasks.remove_dir")
@patch("predictions.tasks.post_process_prediction", return_value=1)
def test_sync_prediction_deletes_input_tiles_once_the_run_is_over(
    mock_post_run, mock_remove, _reason, _step, settings, user, status, flag, deleted
):
    from predictions.tasks import sync_prediction_status
    from shared.storage import StoragePaths

    settings.DELETE_PREDICTION_INPUT_TILES = flag
    prediction = _completed_prediction(user, "rid-6")
    prediction.imagery = {"post": "https://t/{z}/{x}/{y}.png", "pre": "https://t/{z}/{x}/{y}.png"}
    prediction.status = "running"
    prediction.save()

    with patch("predictions.tasks.get_run_status", return_value=status):
        sync_prediction_status.func(prediction_id=prediction.id)

    expected = [StoragePaths.prediction_input_dir_uri(prediction.id, name) for name in ("post", "pre")]
    assert sorted(c.args[0] for c in mock_remove.call_args_list) == (expected if deleted else [])


# --- Visibility / anonymous-read matrix ---------------------------------


def test_anon_dataset_list_excludes_private(anon_client, published_dataset):
    response = anon_client.get("/api/v1/datasets/")
    assert response.status_code == 200
    assert response.json()["results"] == []


def test_anon_dataset_list_includes_public(anon_client, published_dataset):
    published_dataset.visibility = "public"
    published_dataset.save(update_fields=["visibility"])
    response = anon_client.get("/api/v1/datasets/")
    assert response.status_code == 200
    body = response.json()
    assert len(body["results"]) == 1
    assert body["results"][0]["stac_id"] == "ds-banepa"


def test_anon_dataset_retrieve_private_returns_404(anon_client, published_dataset):
    response = anon_client.get(f"/api/v1/datasets/{published_dataset.id}/")
    assert response.status_code == 404


def test_anon_dataset_retrieve_public_returns_200(anon_client, published_dataset):
    published_dataset.visibility = "public"
    published_dataset.save(update_fields=["visibility"])
    response = anon_client.get(f"/api/v1/datasets/{published_dataset.id}/")
    assert response.status_code == 200
    assert response.json()["visibility"] == "public"


def test_anon_dataset_write_rejected(anon_client, aoi):
    response = anon_client.post("/api/v1/datasets/build/", data={}, format="json")
    assert response.status_code in (401, 403)


def test_owner_sees_own_private_dataset(client, published_dataset):
    response = client.get(f"/api/v1/datasets/{published_dataset.id}/")
    assert response.status_code == 200
    assert response.json()["visibility"] == "private"


@pytest.mark.usefixtures("licensed_imagery")
@patch("datasets.views.get_dataset", return_value=pystac.Item("d", None, None, datetime.now(UTC), {}))
def test_dataset_publish_toggle_round_trip(_, client, published_dataset, anon_client):
    response = client.post(f"/api/v1/datasets/{published_dataset.id}/publish/")
    assert response.status_code == 200
    assert response.json()["visibility"] == "public"

    response = anon_client.get(f"/api/v1/datasets/{published_dataset.id}/")
    assert response.status_code == 200

    response = client.post(f"/api/v1/datasets/{published_dataset.id}/unpublish/")
    assert response.status_code == 200
    assert response.json()["visibility"] == "private"

    response = anon_client.get(f"/api/v1/datasets/{published_dataset.id}/")
    assert response.status_code == 404


def test_anon_local_model_list_excludes_private(anon_client, local_model):
    response = anon_client.get("/api/v1/local-models/")
    assert response.status_code == 200
    assert response.json()["results"] == []


def test_anon_local_model_retrieve_public_returns_200(anon_client, local_model):
    local_model.visibility = "public"
    local_model.save(update_fields=["visibility"])
    response = anon_client.get(f"/api/v1/local-models/{local_model.id}/")
    assert response.status_code == 200
    assert response.json()["visibility"] == "public"


def test_local_model_publish_toggle_round_trip(client, local_model, anon_client):
    response = client.post(f"/api/v1/local-models/{local_model.id}/publish/")
    assert response.status_code == 200
    assert response.json()["visibility"] == "public"

    response = anon_client.get(f"/api/v1/local-models/{local_model.id}/")
    assert response.status_code == 200

    response = client.post(f"/api/v1/local-models/{local_model.id}/unpublish/")
    assert response.status_code == 200
    assert response.json()["visibility"] == "private"

    response = anon_client.get(f"/api/v1/local-models/{local_model.id}/")
    assert response.status_code == 404


def test_other_user_sees_only_public_datasets(other_user, published_dataset):
    other_client = APIClient()
    other_client.force_authenticate(user=other_user)
    response = other_client.get("/api/v1/datasets/")
    assert response.status_code == 200
    assert response.json()["results"] == []

    published_dataset.visibility = "public"
    published_dataset.save(update_fields=["visibility"])
    response = other_client.get("/api/v1/datasets/")
    assert len(response.json()["results"]) == 1


def test_admin_sees_all_datasets(admin_client, published_dataset):
    response = admin_client.get("/api/v1/datasets/")
    assert response.status_code == 200
    assert len(response.json()["results"]) == 1


def _roof_dataset() -> pystac.Item:
    properties = {"label:properties": ["roof"], "label:classes": [{"name": "roof", "classes": ["iron"]}]}
    return pystac.Item("roofs", None, None, datetime.now(UTC), properties)


def _submit(client, dataset: Dataset, **extra) -> object:
    payload = {
        "base_model_stac_id": "unet-segmentation",
        "dataset_stac_id": dataset.stac_id,
        "model_name": "roofs-v1",
        **extra,
    }
    return client.post("/api/v1/trainings/submit/", data=payload, format="json")


@patch("trainings.views.item_exists", return_value=True)
@patch("trainings.views.submit_training")
def test_training_submit_keeps_a_class_map_that_resolves_the_dataset(
    mock_task, mock_item_exists, client, published_dataset, registered_base_model
):
    with patch("trainings.views.get_dataset", return_value=_roof_dataset()):
        response = _submit(client, published_dataset, class_map={"roof=iron": "building"})

    assert response.status_code == 202, response.content
    assert response.json()["class_map"] == {"roof=iron": "building"}
    assert TrainingRunRef.objects.get(local_model__name="roofs-v1").class_map == {"roof=iron": "building"}
    mock_task.enqueue.assert_called_once()


@pytest.mark.parametrize(
    ("class_map", "message"),
    [
        ({}, "dataset classes ['roof=iron'] match no model class ['background', 'building']"),
        ({"roof=iron": "metal"}, "'metal' is not a model class"),
        ({"roof=tin": "building"}, "'roof=tin' is not a dataset class"),
    ],
    ids=["unmatched", "unknown-model-class", "unknown-dataset-class"],
)
@patch("trainings.views.item_exists", return_value=True)
@patch("trainings.views.submit_training")
def test_training_submit_rejects_classes_that_do_not_map(
    mock_task, mock_item_exists, client, published_dataset, registered_base_model, class_map, message
):
    with patch("trainings.views.get_dataset", return_value=_roof_dataset()):
        response = _submit(client, published_dataset, class_map=class_map)

    assert response.status_code == 400
    assert message in response.json()["error"]["details"]["class_map"][0]
    assert not TrainingRunRef.objects.filter(local_model__name="roofs-v1").exists()
    mock_task.enqueue.assert_not_called()


@pytest.mark.parametrize(("feature_count", "has_pmtiles"), [(0, False), (3, True), (None, True)])
def test_prediction_outputs_list_pmtiles_only_when_the_result_may_have_features(
    client, prediction, feature_count, has_pmtiles
):
    Prediction.objects.filter(pk=prediction.pk).update(feature_count=feature_count)

    detail = client.get(f"/api/v1/predictions/{prediction.id}/").json()
    result = client.get(f"/api/v1/predictions/{prediction.id}/result/").json()

    assert detail["feature_count"] == feature_count
    assert ("pmtiles" in detail["assets"]) is has_pmtiles
    assert ("pmtiles" in result) is has_pmtiles
    assert {"geojson", "geoparquet"} <= detail["assets"].keys() & result.keys()


@patch("predictions.post_run._generate_pmtiles")
@patch("predictions.post_run.generate_geoparquet")
@patch("predictions.post_run.UPath")
@patch("predictions.post_run.get_item")
@patch("predictions.post_run.item_exists", return_value=True)
@patch("fair.stac.validators.validate_predictions_geojson", return_value=[])
@patch(
    "predictions.post_run._load_geojson",
    return_value={"type": "FeatureCollection", "features": [{"type": "Feature"}] * 3},
)
def test_post_process_returns_the_number_of_features_it_wrote(
    _load, _validate, _exists, _item, _upath, _geoparquet, _pmtiles, db, user
):
    from predictions.post_run import post_process_prediction

    assert post_process_prediction(_completed_prediction(user, "rid-count")) == 3

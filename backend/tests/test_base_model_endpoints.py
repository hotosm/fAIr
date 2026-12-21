import copy
from unittest.mock import MagicMock, patch

import pystac
import pytest
from rest_framework.test import APIClient

from accounts.models import OsmUser
from modelregistry.models import BaseModel, Category, LocalModel
from modelregistry.tasks import register_base_model
from shared.integrations.stac import serialize_item
from stars.models import Star

BUNDLED_ENTRYPOINT = "models.demo.pipeline:predict"
SOURCE_CODE = {"href": "https://example.com/src", "mlm:entrypoint": BUNDLED_ENTRYPOINT}
VALID_ITEM = {
    "type": "Feature",
    "id": "test-basemodel",
    "properties": {"mlm:name": "test-basemodel"},
    "assets": {"source-code": SOURCE_CODE},
}


def _stac_item_dict(item_id: str = "meta-model") -> dict:
    from datetime import UTC, datetime

    item = pystac.Item(
        id=item_id,
        geometry={"type": "Point", "coordinates": [0, 0]},
        bbox=[0, 0, 0, 0],
        datetime=datetime.now(UTC),
        properties={"title": "Old title", "description": "Old", "mlm:name": item_id},
    )
    return item.to_dict()


def _stac_item(*_: object) -> pystac.Item:
    return pystac.Item.from_dict(_stac_item_dict())


@pytest.fixture(autouse=True)
def _bundled_pipeline(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(
        "modelregistry.views.importlib.util.find_spec",
        lambda name: object() if name == BUNDLED_ENTRYPOINT.split(":")[0] else None,
    )


class _FakeResponse:
    def __init__(self, payload: dict) -> None:
        self._payload = payload

    def raise_for_status(self) -> None:
        return None

    def json(self) -> dict:
        return self._payload


def _client(u: OsmUser) -> APIClient:
    api = APIClient()
    api.force_authenticate(user=u)
    return api


def test_register_requires_admin(user: OsmUser) -> None:
    resp = _client(user).post("/api/v1/base-models/", {"stac_item": VALID_ITEM}, format="json")
    assert resp.status_code == 403
    assert not BaseModel.objects.exists()


@patch("modelregistry.views.register_base_model")
def test_register_creates_row_and_returns_202(mock_task, admin_user: OsmUser) -> None:
    resp = _client(admin_user).post("/api/v1/base-models/", {"stac_item": VALID_ITEM}, format="json")
    assert resp.status_code == 202
    base_model = BaseModel.objects.get(name="test-basemodel")
    assert base_model.status == BaseModel.Status.REGISTERING
    assert base_model.user_id == admin_user.osm_id
    assert base_model.category_id == "other"
    item = mock_task.enqueue.call_args.kwargs["stac_item"]
    assert item["properties"]["mlm:name"] == "test-basemodel"
    assert item["properties"]["fair:category"] == "other"


@patch("modelregistry.views.register_base_model")
def test_register_stores_category(mock_task, admin_user: OsmUser) -> None:
    resp = _client(admin_user).post(
        "/api/v1/base-models/",
        {"stac_item": VALID_ITEM, "category": "buildings"},
        format="json",
    )
    assert resp.status_code == 202
    assert BaseModel.objects.get(name="test-basemodel").category_id == "buildings"
    item = mock_task.enqueue.call_args.kwargs["stac_item"]
    assert item["properties"]["fair:category"] == "buildings"


@patch("modelregistry.views.register_base_model")
def test_register_with_inference_endpoint_sets_asset(mock_task, admin_user: OsmUser) -> None:
    resp = _client(admin_user).post(
        "/api/v1/base-models/",
        {"stac_item": VALID_ITEM, "inference_endpoint": "https://predict.example.com/m"},
        format="json",
    )
    assert resp.status_code == 202
    asset = mock_task.enqueue.call_args.kwargs["stac_item"]["assets"]["mlm:inference-endpoint"]
    assert asset["href"] == "https://predict.example.com/m"
    assert asset["roles"] == ["mlm:inference-endpoint"]


@patch("modelregistry.views.register_base_model")
def test_register_without_inference_endpoint_leaves_item(mock_task, admin_user: OsmUser) -> None:
    resp = _client(admin_user).post("/api/v1/base-models/", {"stac_item": VALID_ITEM}, format="json")
    assert resp.status_code == 202
    item = mock_task.enqueue.call_args.kwargs["stac_item"]
    assert "mlm:inference-endpoint" not in item.get("assets", {})


def test_register_rejects_a_local_model_name_in_any_case(admin_user: OsmUser) -> None:
    base = BaseModel.objects.create(name="other-base", user=admin_user, category_id="other")
    LocalModel.objects.create(name="test-basemodel", base_model=base, user=admin_user)
    item = copy.deepcopy(VALID_ITEM)
    item["properties"]["mlm:name"] = "Test-BaseModel"

    resp = _client(admin_user).post("/api/v1/base-models/", {"stac_item": item}, format="json")

    assert resp.status_code == 400
    assert "local model name" in str(resp.data)
    assert not BaseModel.objects.filter(name="Test-BaseModel").exists()


@pytest.mark.parametrize(
    "entrypoint",
    [None, "json:loads", "models.demo.pipeline", "models.not_bundled.pipeline:predict"],
)
def test_register_rejects_unbundled_pipeline(admin_user: OsmUser, entrypoint: str | None) -> None:
    source = {"href": "https://example.com/src"}
    if entrypoint:
        source["mlm:entrypoint"] = entrypoint
    item = {**VALID_ITEM, "assets": {"source-code": source}}
    resp = _client(admin_user).post("/api/v1/base-models/", {"stac_item": item}, format="json")
    assert resp.status_code == 400
    assert "entrypoint" in str(resp.data) or "not in this backend image" in str(resp.data)
    assert not BaseModel.objects.exists()


@pytest.mark.parametrize(
    ("entrypoint", "runtime_key"),
    [
        ("bogota_trees.pipeline:predict", "mlm:training"),
        ("bogota_trees.pipeline:run", "batch-inference"),
        ("bogota_trees.pipeline", "batch-inference"),
    ],
)
def test_register_rejects_an_outside_entrypoint_that_is_not_predict_only(
    admin_user: OsmUser, entrypoint: str, runtime_key: str
) -> None:
    source = {"href": "https://example.com/src", "mlm:entrypoint": entrypoint}
    runtime = {"href": "ghcr.io/example/bogota-trees:latest"}
    item = {**VALID_ITEM, "assets": {"source-code": source, runtime_key: runtime}}
    resp = _client(admin_user).post("/api/v1/base-models/", {"stac_item": item}, format="json")
    assert resp.status_code == 400
    assert not BaseModel.objects.exists()


@pytest.mark.parametrize("runtime_key", [None, "batch-inference"])
@patch("modelregistry.views.register_base_model")
def test_register_accepts_a_prediction_only_model_outside_the_backend_image(
    mock_task: MagicMock, admin_user: OsmUser, runtime_key: str | None
) -> None:
    source = {"href": "https://example.com/src", "mlm:entrypoint": "bogota_trees.pipeline:predict"}
    assets = {"source-code": source}
    if runtime_key:
        assets[runtime_key] = {"href": "ghcr.io/example/bogota-trees:latest"}
    item = {**VALID_ITEM, "assets": assets}
    resp = _client(admin_user).post("/api/v1/base-models/", {"stac_item": item}, format="json")
    assert resp.status_code == 202
    mock_task.enqueue.assert_called_once()


def test_register_rejects_missing_mlm_name(admin_user: OsmUser) -> None:
    resp = _client(admin_user).post(
        "/api/v1/base-models/", {"stac_item": {"properties": {}}}, format="json"
    )
    assert resp.status_code == 400
    assert not BaseModel.objects.exists()


@patch("modelregistry.views.register_base_model")
def test_register_from_url_stores_fetched_item(
    mock_task, admin_user: OsmUser, monkeypatch: pytest.MonkeyPatch
) -> None:
    fetched = {
        "type": "Feature",
        "properties": {"mlm:name": "url-model"},
        "assets": {"source-code": SOURCE_CODE},
    }
    monkeypatch.setattr(
        "modelregistry.views.httpx.get",
        lambda *args, **kwargs: _FakeResponse(fetched),
    )
    resp = _client(admin_user).post(
        "/api/v1/base-models/",
        {"stac_item_url": "https://example.com/item.json", "category": "roads"},
        format="json",
    )
    assert resp.status_code == 202
    assert BaseModel.objects.get(name="url-model").category_id == "roads"
    item = mock_task.enqueue.call_args.kwargs["stac_item"]
    assert item["properties"]["mlm:name"] == "url-model"
    assert item["properties"]["fair:category"] == "roads"


def test_register_rejects_both_sources(admin_user: OsmUser) -> None:
    resp = _client(admin_user).post(
        "/api/v1/base-models/",
        {"stac_item": VALID_ITEM, "stac_item_url": "https://example.com/item.json"},
        format="json",
    )
    assert resp.status_code == 400
    assert not BaseModel.objects.exists()


def test_register_rejects_neither_source(admin_user: OsmUser) -> None:
    resp = _client(admin_user).post("/api/v1/base-models/", {"category": "buildings"}, format="json")
    assert resp.status_code == 400
    assert not BaseModel.objects.exists()


def test_register_rejects_unreachable_url(admin_user: OsmUser, monkeypatch: pytest.MonkeyPatch) -> None:
    import httpx

    def _raise(*args, **kwargs):
        raise httpx.ConnectError("boom")

    monkeypatch.setattr("modelregistry.views.httpx.get", _raise)
    resp = _client(admin_user).post(
        "/api/v1/base-models/",
        {"stac_item_url": "https://example.com/item.json"},
        format="json",
    )
    assert resp.status_code == 400
    assert not BaseModel.objects.exists()


def test_list_visible_to_authenticated(user: OsmUser, admin_user: OsmUser) -> None:
    BaseModel.objects.create(name="m1", user=admin_user, status=BaseModel.Status.ACTIVE)
    resp = _client(user).get("/api/v1/base-models/")
    assert resp.status_code == 200
    assert resp.data["count"] == 1


def test_list_is_public_and_hides_private(admin_user: OsmUser) -> None:
    from shared.enums import Visibility

    BaseModel.objects.create(
        name="pub", user=admin_user, visibility=Visibility.PUBLIC, status=BaseModel.Status.ACTIVE
    )
    BaseModel.objects.create(name="priv", user=admin_user, visibility=Visibility.PRIVATE)
    resp = APIClient().get("/api/v1/base-models/")
    assert resp.status_code == 200
    names = {row["name"] for row in resp.data["results"]}
    assert names == {"pub"}


def test_retrieve_is_public(admin_user: OsmUser) -> None:
    model = BaseModel.objects.create(name="pub", user=admin_user, status=BaseModel.Status.ACTIVE)
    resp = APIClient().get(f"/api/v1/base-models/{model.id}/")
    assert resp.status_code == 200
    assert resp.data["name"] == "pub"
    assert "stac_item_id" in resp.data


def test_list_exposes_star_count(user: OsmUser, admin_user: OsmUser) -> None:
    model = BaseModel.objects.create(name="ramp", user=admin_user, status=BaseModel.Status.ACTIVE)
    Star.objects.create(target_id=model.name, user=user)
    resp = _client(user).get("/api/v1/base-models/")
    assert resp.status_code == 200
    row = next(m for m in resp.data["results"] if m["name"] == "ramp")
    assert row["star_count"] == 1
    assert row["is_starred"] is True


def test_list_orders_by_total_runs(admin_user: OsmUser) -> None:
    for name, runs in [("rare", 1), ("popular", 9)]:
        model = BaseModel.objects.create(name=name, user=admin_user, status=BaseModel.Status.ACTIVE)
        BaseModel.objects.filter(pk=model.pk).update(prediction_runs=runs)
    resp = APIClient().get("/api/v1/base-models/?ordering=-total_runs")
    assert resp.status_code == 200
    assert [row["name"] for row in resp.data["results"]] == ["popular", "rare"]


def test_register_task_stores_stac_item_id(admin_user: OsmUser) -> None:
    base_model = BaseModel.objects.create(name="dino", user=admin_user)
    with patch("modelregistry.tasks.for_user") as mock_for_user:
        mock_for_user.return_value.register_base_model.return_value = "dino-v2"
        register_base_model.func(base_model_id=base_model.id, stac_item=VALID_ITEM)
    base_model.refresh_from_db()
    assert base_model.stac_item_id == "dino-v2"
    assert base_model.status == BaseModel.Status.ACTIVE


@patch("modelregistry.views.patch_item")
@patch("modelregistry.views.get_item", side_effect=_stac_item)
@patch("fair.stac.validators.validate_item", return_value=[])
def test_base_model_pin_sets_db_flag_and_stac(
    mock_validate, mock_get, mock_stac, admin_user: OsmUser
) -> None:
    base_model = BaseModel.objects.create(name="pin-me", user=admin_user, stac_item_id="pin-me")
    resp = _client(admin_user).patch(
        f"/api/v1/base-models/{base_model.id}/pin/", {"is_pinned": True}, format="json"
    )
    assert resp.status_code == 200
    assert resp.data["is_pinned"] is True
    base_model.refresh_from_db()
    assert base_model.is_pinned is True
    collection, item_id, props = mock_stac.call_args.args
    assert collection == "base-models"
    assert item_id == "pin-me"
    assert props == {"fair:pinned": True}


@patch("modelregistry.views.patch_item")
@patch("modelregistry.views.get_item", side_effect=_stac_item)
@patch("fair.stac.validators.validate_item", return_value=[])
def test_deprecating_a_base_model_retires_it_everywhere(
    mock_validate, mock_get, mock_stac, admin_user: OsmUser
) -> None:
    base_model = BaseModel.objects.create(
        name="retire-me",
        user=admin_user,
        stac_item_id="retire-me",
        category_id="buildings",
        is_pinned=True,
        status=BaseModel.Status.ACTIVE,
    )
    Category.objects.filter(slug="buildings").update(default_model=base_model)
    Star.objects.create(target_id=base_model.name, user=admin_user)

    resp = _client(admin_user).post(f"/api/v1/base-models/{base_model.id}/deprecate/")

    assert resp.status_code == 200
    assert (resp.data["status"], resp.data["star_count"]) == ("archived", 1)
    base_model.refresh_from_db()
    assert base_model.status == BaseModel.Status.ARCHIVED
    assert base_model.is_pinned is False
    assert Category.objects.get(slug="buildings").default_model is None
    collection, item_id, props = mock_stac.call_args.args
    assert (collection, item_id) == ("base-models", "retire-me")
    assert props == {"deprecated": True, "fair:pinned": False}


@patch("modelregistry.views.patch_item")
@patch("modelregistry.views.get_item", side_effect=_stac_item)
@patch(
    "fair.stac.validators.validate_item",
    return_value=["fair:hyperparameters_spec declares 21 keys, more than 10"],
)
def test_a_base_model_whose_item_breaks_newer_rules_can_be_deprecated(
    mock_validate, mock_get, mock_stac, admin_user: OsmUser
) -> None:
    base_model = BaseModel.objects.create(
        name="legacy", user=admin_user, stac_item_id="legacy", status=BaseModel.Status.ACTIVE
    )

    resp = _client(admin_user).post(f"/api/v1/base-models/{base_model.id}/deprecate/")

    assert resp.status_code == 200
    base_model.refresh_from_db()
    assert base_model.status == BaseModel.Status.ARCHIVED
    assert mock_stac.call_args.args == ("base-models", "legacy", {"deprecated": True, "fair:pinned": False})


def test_deprecating_a_base_model_requires_admin(user: OsmUser, admin_user: OsmUser) -> None:
    base_model = BaseModel.objects.create(name="keep-me", user=admin_user, status=BaseModel.Status.ACTIVE)

    resp = _client(user).post(f"/api/v1/base-models/{base_model.id}/deprecate/")

    assert resp.status_code == 403
    base_model.refresh_from_db()
    assert base_model.status == BaseModel.Status.ACTIVE


@patch("modelregistry.views.patch_item")
def test_a_registering_base_model_cannot_be_deprecated(mock_stac, admin_user: OsmUser) -> None:
    base_model = BaseModel.objects.create(
        name="in-flight", user=admin_user, stac_item_id="in-flight", status=BaseModel.Status.REGISTERING
    )

    resp = _client(admin_user).post(f"/api/v1/base-models/{base_model.id}/deprecate/")

    assert resp.status_code == 409
    base_model.refresh_from_db()
    assert base_model.status == BaseModel.Status.REGISTERING
    mock_stac.assert_not_called()


@pytest.mark.parametrize("released", [True, False])
@patch("modelregistry.deletion.cluster_configured", return_value=True)
@patch("modelregistry.deletion.release_knative_service")
def test_an_archived_base_model_releases_its_service(
    mock_release, mock_cluster, released: bool, admin_user: OsmUser
) -> None:
    mock_release.return_value = released
    base_model = BaseModel.objects.create(
        name="retired", user=admin_user, stac_item_id="meta-model", status=BaseModel.Status.ARCHIVED
    )
    LocalModel.objects.create(name="built-on-retired", base_model=base_model, user=admin_user)

    resp = _client(admin_user).post(f"/api/v1/base-models/{base_model.id}/release-service/")

    assert resp.status_code == 200
    assert resp.json() == {"released": released, "local_model_count": 1}
    mock_release.assert_called_once_with("retired")
    base_model.refresh_from_db()
    assert base_model.status == BaseModel.Status.ARCHIVED


@patch("modelregistry.deletion.cluster_configured", return_value=False)
@patch("modelregistry.deletion.release_knative_service")
def test_a_stack_without_a_cluster_has_no_service_to_release(
    mock_release, mock_cluster, admin_user: OsmUser
) -> None:
    base_model = BaseModel.objects.create(
        name="retired", user=admin_user, stac_item_id="meta-model", status=BaseModel.Status.ARCHIVED
    )

    resp = _client(admin_user).post(f"/api/v1/base-models/{base_model.id}/release-service/")

    assert resp.status_code == 200
    assert resp.json() == {"released": False, "local_model_count": 0}
    mock_release.assert_not_called()


@pytest.mark.parametrize("model_status", [BaseModel.Status.ACTIVE, BaseModel.Status.REGISTERING])
@patch("modelregistry.deletion.release_knative_service")
def test_only_an_archived_base_model_can_release_its_service(
    mock_release, model_status: str, admin_user: OsmUser
) -> None:
    base_model = BaseModel.objects.create(
        name="in-use", user=admin_user, stac_item_id="in-use", status=model_status
    )

    resp = _client(admin_user).post(f"/api/v1/base-models/{base_model.id}/release-service/")

    assert resp.status_code == 409
    mock_release.assert_not_called()


@patch("modelregistry.deletion.release_knative_service")
def test_releasing_a_service_requires_admin(
    mock_release, user: OsmUser, admin_user: OsmUser
) -> None:
    base_model = BaseModel.objects.create(
        name="retired", user=admin_user, stac_item_id="retired", status=BaseModel.Status.ARCHIVED
    )

    resp = _client(user).post(f"/api/v1/base-models/{base_model.id}/release-service/")

    assert resp.status_code == 403
    mock_release.assert_not_called()


_PREVIEW = {
    "center": [85.52, 27.63],
    "bbox": [85.51, 27.62, 85.53, 27.64],
    "zoom": {"recommended": 19},
    "imagery": {"url": "https://old.example/{z}/{x}/{y}", "type": "tms", "name": "Old imagery"},
    "place": {"name": "Banepa", "country": "Nepal", "country_code": "NP"},
}


def _stac_item_with_preview(*_: object) -> pystac.Item:
    item = _stac_item()
    item.properties["fair:preview"] = copy.deepcopy(_PREVIEW)
    return item


@patch("modelregistry.views.patch_item")
@patch("modelregistry.views.get_item", side_effect=_stac_item_with_preview)
@patch("fair.stac.validators.validate_item", return_value=[])
@patch(
    "modelregistry.views.get_cached_item",
    return_value={"geometry": {"type": "Point", "coordinates": [-13.23723, 8.47532]}},
)
def test_base_model_pin_writes_preview_imagery_and_location(
    mock_cached, mock_validate, mock_getitem, mock_stac, admin_user: OsmUser
) -> None:
    base_model = BaseModel.objects.create(name="pin-me", user=admin_user, stac_item_id="pin-me")
    resp = _client(admin_user).patch(
        f"/api/v1/base-models/{base_model.id}/pin/",
        {
            "is_pinned": True,
            "preview_imagery": "https://tiles.example/{z}/{x}/{y}.png",
            "preview_location": {"type": "Point", "coordinates": [-13.23723, 8.47532]},
        },
        format="json",
    )
    assert resp.status_code == 200
    props = mock_stac.call_args.args[2]
    assert props["fair:pinned"] is True
    preview = props["fair:preview"]
    assert preview["imagery"] == {"url": "https://tiles.example/{z}/{x}/{y}.png", "type": "tms"}
    assert preview["center"] == [-13.23723, 8.47532]
    assert "bbox" not in preview
    assert preview["zoom"] == _PREVIEW["zoom"]
    assert preview["place"]["country"] == "Sierra Leone"
    assert props["fair:preview_country"] == "Sierra Leone"


@patch("modelregistry.views.patch_item")
@patch("modelregistry.views.get_item", side_effect=_stac_item_with_preview)
@patch("fair.stac.validators.validate_item", return_value=[])
def test_base_model_pin_imagery_only_keeps_preview_location(
    mock_validate, mock_getitem, mock_stac, admin_user: OsmUser
) -> None:
    base_model = BaseModel.objects.create(name="pin-me", user=admin_user, stac_item_id="pin-me")
    resp = _client(admin_user).patch(
        f"/api/v1/base-models/{base_model.id}/pin/",
        {"is_pinned": True, "preview_imagery": "https://tiles.example/{z}/{x}/{y}.png"},
        format="json",
    )
    assert resp.status_code == 200
    props = mock_stac.call_args.args[2]
    assert props["fair:preview"]["center"] == _PREVIEW["center"]
    assert props["fair:preview"]["bbox"] == _PREVIEW["bbox"]
    assert props["fair:preview"]["place"] == _PREVIEW["place"]
    assert "fair:preview_country" not in props


@patch("modelregistry.views.patch_item")
@patch("modelregistry.views.get_item", side_effect=_stac_item)
def test_base_model_pin_preview_rejected_without_existing_preview(
    mock_getitem, mock_stac, admin_user: OsmUser
) -> None:
    base_model = BaseModel.objects.create(name="pin-me", user=admin_user, stac_item_id="pin-me")
    resp = _client(admin_user).patch(
        f"/api/v1/base-models/{base_model.id}/pin/",
        {"is_pinned": True, "preview_imagery": "https://tiles.example/{z}/{x}/{y}.png"},
        format="json",
    )
    assert resp.status_code == 400
    assert "fair:preview" in str(resp.data)
    mock_stac.assert_not_called()
    base_model.refresh_from_db()
    assert base_model.is_pinned is False


@patch("modelregistry.views.patch_item")
def test_base_model_pin_skips_stac_when_unpublished(mock_stac, admin_user: OsmUser) -> None:
    base_model = BaseModel.objects.create(name="pin-me", user=admin_user)
    resp = _client(admin_user).patch(
        f"/api/v1/base-models/{base_model.id}/pin/", {"is_pinned": True}, format="json"
    )
    assert resp.status_code == 200
    base_model.refresh_from_db()
    assert base_model.is_pinned is True
    mock_stac.assert_not_called()


def test_base_model_pin_rejects_invalid_location(admin_user: OsmUser) -> None:
    base_model = BaseModel.objects.create(name="pin-me", user=admin_user, stac_item_id="pin-me")
    resp = _client(admin_user).patch(
        f"/api/v1/base-models/{base_model.id}/pin/",
        {"is_pinned": True, "preview_location": {"type": "Polygon", "coordinates": []}},
        format="json",
    )
    assert resp.status_code == 400


def test_base_model_pin_blocks_non_admin(user: OsmUser, admin_user: OsmUser) -> None:
    base_model = BaseModel.objects.create(name="pin-me", user=admin_user, stac_item_id="pin-me")
    resp = _client(user).patch(
        f"/api/v1/base-models/{base_model.id}/pin/", {"is_pinned": True}, format="json"
    )
    assert resp.status_code == 403


def test_base_model_expand_stac_inlines_item(admin_user: OsmUser) -> None:
    base_model = BaseModel.objects.create(name="dino", user=admin_user, stac_item_id="dino-v1")
    fake_item = {"id": "dino-v1", "properties": {"mlm:name": "dino"}, "assets": {}}
    items = {("base-models", "dino-v1"): fake_item}
    with patch("shared.stac_expand.bulk_get_cached_items", return_value=items) as mock_get:
        resp = _client(admin_user).get(f"/api/v1/base-models/{base_model.id}/?expand=stac")
    assert resp.status_code == 200
    assert resp.data["stac"] == fake_item
    mock_get.assert_called_once_with([("base-models", "dino-v1")])


def test_base_model_default_response_has_null_stac(admin_user: OsmUser) -> None:
    base_model = BaseModel.objects.create(name="dino", user=admin_user, stac_item_id="dino-v1")
    with patch("shared.stac_expand.bulk_get_cached_items") as mock_get:
        resp = _client(admin_user).get(f"/api/v1/base-models/{base_model.id}/")
    assert resp.status_code == 200
    assert resp.data["stac"] is None
    mock_get.assert_not_called()


def test_local_model_has_category(admin_user: OsmUser) -> None:
    base_model = BaseModel.objects.create(name="dino-base", user=admin_user, stac_item_id="dino-base")
    model = LocalModel.objects.create(name="lm1", base_model=base_model, user=admin_user)
    assert model.category_id == "other"
    resp = _client(admin_user).get(f"/api/v1/local-models/{model.id}/")
    assert resp.status_code == 200
    assert resp.data["category"] == "other"
    assert resp.data["base_model"] == base_model.id
    assert resp.data["base_model_name"] == "dino-base"


def test_local_models_filter_by_base_model(admin_user: OsmUser) -> None:
    base_a = BaseModel.objects.create(name="base-a", user=admin_user, stac_item_id="base-a")
    base_b = BaseModel.objects.create(name="base-b", user=admin_user, stac_item_id="base-b")
    LocalModel.objects.create(name="lm-a", base_model=base_a, stac_item_id="lm-a", user=admin_user)
    LocalModel.objects.create(name="lm-b", base_model=base_b, stac_item_id="lm-b", user=admin_user)
    resp = _client(admin_user).get(f"/api/v1/local-models/?base_model={base_a.id}")
    assert resp.status_code == 200
    names = {row["name"] for row in resp.data["results"]}
    assert names == {"lm-a"}


def test_category_list_is_public(db) -> None:
    resp = APIClient().get("/api/v1/categories/")
    assert resp.status_code == 200
    assert {"buildings", "other", "roads"} <= {c["slug"] for c in resp.data["results"]}


def test_category_create_requires_admin(user: OsmUser, admin_user: OsmUser) -> None:
    from modelregistry.models import Category

    body = {"slug": "cars", "label": "Cars"}
    assert _client(user).post("/api/v1/categories/", body, format="json").status_code == 403
    resp = _client(admin_user).post("/api/v1/categories/", body, format="json")
    assert resp.status_code == 201
    assert Category.objects.filter(slug="cars").exists()


def test_category_delete_blocked_when_in_use(admin_user: OsmUser) -> None:
    BaseModel.objects.create(name="b1", user=admin_user, category_id="buildings")
    resp = _client(admin_user).delete("/api/v1/categories/buildings/")
    assert resp.status_code == 409


def test_category_delete_unused_ok(admin_user: OsmUser) -> None:
    resp = _client(admin_user).delete("/api/v1/categories/trees/")
    assert resp.status_code == 204


def test_category_lists_default_model(admin_user: OsmUser) -> None:
    from modelregistry.models import Category

    trees = BaseModel.objects.create(
        name="t1", user=admin_user, category_id="trees", stac_item_id="bogota-trees"
    )
    Category.objects.filter(slug="trees").update(default_model=trees)
    rows = {c["slug"]: c for c in APIClient().get("/api/v1/categories/").data["results"]}
    assert rows["trees"]["default_model"] == "bogota-trees"
    assert rows["roads"]["default_model"] is None


def test_category_default_model_must_share_category(admin_user: OsmUser) -> None:
    from django.core.exceptions import ValidationError

    from modelregistry.admin import CategoryForm
    from modelregistry.models import Category

    roads = BaseModel.objects.create(name="r1", user=admin_user, category_id="roads")
    trees = Category.objects.get(slug="trees")
    trees.default_model = roads
    with pytest.raises(ValidationError) as error:
        trees.full_clean()
    assert "default_model" in error.value.message_dict
    assert list(CategoryForm(instance=trees).fields["default_model"].queryset) == []


def test_admin_sets_and_clears_category_default_model(user: OsmUser, admin_user: OsmUser) -> None:
    from modelregistry.models import Category

    trees = BaseModel.objects.create(
        status=BaseModel.Status.ACTIVE,
        is_pinned=True,
        name="t1",
        user=admin_user,
        category_id="trees",
        stac_item_id="bogota-trees",
    )
    body = {"default_model": "bogota-trees"}
    assert _client(user).patch("/api/v1/categories/trees/", body, format="json").status_code == 403
    resp = _client(admin_user).patch("/api/v1/categories/trees/", body, format="json")
    assert resp.status_code == 200
    assert resp.data["default_model"] == "bogota-trees"
    assert Category.objects.get(slug="trees").default_model == trees

    body = {"default_model": None}
    resp = _client(admin_user).patch("/api/v1/categories/trees/", body, format="json")
    assert resp.status_code == 200
    assert Category.objects.get(slug="trees").default_model is None


def test_category_default_model_rejects_other_category_and_unknown_id(admin_user: OsmUser) -> None:
    from modelregistry.models import Category

    BaseModel.objects.create(
        status=BaseModel.Status.ACTIVE,
        is_pinned=True,
        name="r1",
        user=admin_user,
        category_id="roads",
        stac_item_id="roads-1",
    )
    for stac_id in ("roads-1", "missing"):
        resp = _client(admin_user).patch(
            "/api/v1/categories/trees/", {"default_model": stac_id}, format="json"
        )
        assert resp.status_code == 400
        assert "default_model" in resp.data["error"]["details"]
    assert Category.objects.get(slug="trees").default_model is None


def test_category_default_model_resolves_a_shared_id_within_the_category(
    admin_user: OsmUser,
) -> None:
    from modelregistry.models import Category

    BaseModel.objects.create(
        status=BaseModel.Status.ACTIVE,
        is_pinned=True,
        name="r1",
        user=admin_user,
        category_id="roads",
        stac_item_id="dup",
    )
    trees = BaseModel.objects.create(
        status=BaseModel.Status.ACTIVE,
        is_pinned=True,
        name="t1",
        user=admin_user,
        category_id="trees",
        stac_item_id="dup",
    )
    url = "/api/v1/categories/trees/"
    resp = _client(admin_user).patch(url, {"default_model": "dup"}, format="json")
    assert resp.status_code == 200
    assert Category.objects.get(slug="trees").default_model == trees

    BaseModel.objects.create(
        status=BaseModel.Status.ACTIVE,
        is_pinned=True,
        name="t2",
        user=admin_user,
        category_id="trees",
        stac_item_id="dup",
    )
    resp = _client(admin_user).patch(url, {"default_model": "dup"}, format="json")
    assert resp.status_code == 400
    assert "default_model" in resp.data["error"]["details"]


def test_category_default_model_must_be_an_active_public_sample(admin_user: OsmUser) -> None:
    from modelregistry.admin import CategoryForm
    from modelregistry.models import Category
    from shared.enums import Visibility

    for stac_id, status, visibility, is_pinned in (
        ("archived", BaseModel.Status.ARCHIVED, Visibility.PUBLIC, True),
        ("private", BaseModel.Status.ACTIVE, Visibility.PRIVATE, True),
        ("not-a-sample", BaseModel.Status.ACTIVE, Visibility.PUBLIC, False),
    ):
        BaseModel.objects.create(
            name=stac_id,
            user=admin_user,
            category_id="trees",
            stac_item_id=stac_id,
            status=status,
            visibility=visibility,
            is_pinned=is_pinned,
        )
        resp = _client(admin_user).patch(
            "/api/v1/categories/trees/", {"default_model": stac_id}, format="json"
        )
        assert resp.status_code == 400
        assert "default_model" in resp.data["error"]["details"]
    assert Category.objects.get(slug="trees").default_model is None
    assert not CategoryForm(instance=Category.objects.get(slug="trees")).fields[
        "default_model"
    ].queryset.exists()


def test_deleting_default_model_clears_category_default(admin_user: OsmUser) -> None:
    from modelregistry.models import Category

    trees = BaseModel.objects.create(name="t1", user=admin_user, category_id="trees")
    Category.objects.filter(slug="trees").update(default_model=trees)
    trees.delete()
    assert Category.objects.get(slug="trees").default_model is None


def test_moving_default_model_clears_old_category_default(admin_user: OsmUser) -> None:
    from modelregistry.models import Category

    model = BaseModel.objects.create(
        name="t1",
        user=admin_user,
        category_id="trees",
        status=BaseModel.Status.ACTIVE,
        is_pinned=True,
    )
    Category.objects.filter(slug="trees").update(default_model=model)
    model.save()
    assert Category.objects.get(slug="trees").default_model == model
    model.category_id = "roads"
    model.save(update_fields=["category"])
    assert Category.objects.get(slug="trees").default_model is None


@pytest.mark.parametrize("full_save", [False, True])
@pytest.mark.parametrize(
    ("field", "value"),
    [
        ("is_pinned", False),
        ("visibility", "private"),
        ("status", "archived"),
        ("status", "failed"),
    ],
)
def test_default_model_is_cleared_when_it_stops_being_an_active_public_sample(
    admin_user: OsmUser, field: str, value: object, full_save: bool
) -> None:
    from modelregistry.models import Category

    model = BaseModel.objects.create(
        name="t1",
        user=admin_user,
        category_id="trees",
        status=BaseModel.Status.ACTIVE,
        is_pinned=True,
    )
    Category.objects.filter(slug="trees").update(default_model=model)
    model.save(update_fields=["last_modified"])
    assert Category.objects.get(slug="trees").default_model == model
    setattr(model, field, value)
    if full_save:
        model.save()
    else:
        model.save(update_fields=[field])
    assert Category.objects.get(slug="trees").default_model is None


def test_default_model_survives_re_registration(admin_user: OsmUser) -> None:
    from modelregistry.models import Category

    model = BaseModel.objects.create(
        name="t1",
        user=admin_user,
        category_id="trees",
        status=BaseModel.Status.ACTIVE,
        is_pinned=True,
    )
    Category.objects.filter(slug="trees").update(default_model=model)
    model.status = BaseModel.Status.REGISTERING
    model.save(update_fields=["status"])
    assert Category.objects.get(slug="trees").default_model == model
    model.status = BaseModel.Status.ACTIVE
    model.save(update_fields=["status"])
    assert Category.objects.get(slug="trees").default_model == model


def test_stac_asset_download_redirects_to_presigned(db, settings) -> None:
    settings.S3_CLIENT = MagicMock()
    settings.BUCKET_NAME = "fair-dev"
    settings.S3_CLIENT.list_objects_v2.return_value = {
        "Contents": [{"Key": "dev/downloads/base-models/dino/model/m.onnx"}]
    }
    with patch("shared.storage.presigned_get_url", return_value="https://fair-dev.s3/x?sig") as p:
        resp = APIClient().get("/api/v1/stac-assets/base-models/dino/model/")
    assert resp.status_code == 302
    assert resp["Location"] == "https://fair-dev.s3/x?sig"
    p.assert_called_once_with("dev/downloads/base-models/dino/model/m.onnx")


def test_stac_asset_download_404_for_unknown_collection_or_asset(db) -> None:
    assert APIClient().get("/api/v1/stac-assets/ghost/x/model/").status_code == 404
    assert APIClient().get("/api/v1/stac-assets/base-models/x/readme/").status_code == 404


def test_stac_asset_download_404_when_object_missing(db, settings) -> None:
    settings.S3_CLIENT = MagicMock()
    settings.S3_CLIENT.list_objects_v2.return_value = {}
    assert APIClient().get("/api/v1/stac-assets/base-models/x/model/").status_code == 404


def test_mirror_and_relink_rewrites_only_downloadable_assets(settings) -> None:
    settings.API_BASE_URL = "https://dev.example/api/v1"
    item = MagicMock()
    item.assets = {
        "model": pystac.Asset(href="http://minio:9000/zenml/base-models/x/model/m.onnx"),
        "readme": pystac.Asset(href="https://github.com/readme"),
    }
    backend = MagicMock()
    backend.get_item.return_value = item
    with (
        patch("shared.integrations.stac._backend", return_value=backend),
        patch("shared.integrations.stac._stream_href_to_bucket") as mock_stream,
        patch("shared.integrations.stac.invalidate_stac_cache"),
    ):
        from shared.integrations.stac import mirror_and_relink_assets

        mirror_and_relink_assets("base-models", "x")
    assert (
        item.assets["model"].href == "https://dev.example/api/v1/stac-assets/base-models/x/model/"
    )
    assert item.assets["readme"].href == "https://github.com/readme"
    mock_stream.assert_called_once()
    backend.publish_item.assert_called_once()


def test_serialized_facet_cannot_rebuild_a_stac_item() -> None:
    # The cache facet drops top-level `type`/`id`, so _merge_validate_write must
    # validate the full item from get_item, never the get_cached_item facet.
    facet = serialize_item(pystac.Item.from_dict(_stac_item_dict()))
    with pytest.raises(pystac.errors.STACTypeError):
        pystac.Item.from_dict(facet)


@patch("modelregistry.views.patch_item")
@patch("modelregistry.views.get_item", side_effect=_stac_item)
@patch("fair.stac.validators.validate_item", return_value=[])
def test_base_model_metadata_edits_title_description_and_preview(
    mock_validate, mock_get, mock_set, admin_user: OsmUser
) -> None:
    model = BaseModel.objects.create(name="meta-model", user=admin_user, stac_item_id="meta-model")
    preview = {
        "center": [1.0, 2.0],
        "zoom": {"recommended": 19},
        "imagery": {"url": "https://t/{z}/{x}/{y}"},
    }
    resp = _client(admin_user).patch(
        f"/api/v1/base-models/{model.id}/metadata/",
        {"title": "New title", "description": "New description", "fair_preview": preview},
        format="json",
    )
    assert resp.status_code == 200
    props = mock_set.call_args.args[2]
    assert props["title"] == "New title"
    assert props["description"] == "New description"
    assert props["fair:preview"] == preview
    mock_get.assert_called_once_with("base-models", "meta-model")
    validated = mock_validate.call_args.args[0]
    assert isinstance(validated, pystac.Item)
    assert validated.properties["title"] == "New title"
    assert validated.properties["fair:preview"] == preview


@patch("modelregistry.views.patch_item")
@patch("modelregistry.views.get_item", side_effect=_stac_item)
@patch("fair.stac.validators.validate_item", return_value=["mlm:tasks is a required property"])
def test_base_model_metadata_rejects_invalid_edit(
    mock_validate, mock_get, mock_set, admin_user: OsmUser
) -> None:
    model = BaseModel.objects.create(name="meta-model", user=admin_user, stac_item_id="meta-model")
    resp = _client(admin_user).patch(
        f"/api/v1/base-models/{model.id}/metadata/", {"title": "New"}, format="json"
    )
    assert resp.status_code == 400
    mock_set.assert_not_called()


def test_base_model_metadata_requires_admin(user: OsmUser) -> None:
    model = BaseModel.objects.create(name="meta-model", user=user, stac_item_id="meta-model")
    resp = _client(user).patch(
        f"/api/v1/base-models/{model.id}/metadata/", {"title": "New"}, format="json"
    )
    assert resp.status_code == 403


@patch("modelregistry.views.patch_item")
@patch("modelregistry.views.get_item", side_effect=_stac_item)
@patch("fair.stac.validators.validate_item", return_value=[])
def test_base_model_stac_patch_merges_arbitrary_properties(
    mock_validate, mock_get, mock_set, admin_user: OsmUser
) -> None:
    model = BaseModel.objects.create(name="meta-model", user=admin_user, stac_item_id="meta-model")
    resp = _client(admin_user).patch(
        f"/api/v1/base-models/{model.id}/stac/",
        {
            "properties": {
                "fair:coverage": "Nepal",
                "description": "Synced",
            }
        },
        format="json",
    )
    assert resp.status_code == 200
    collection, item_id, props = mock_set.call_args.args
    assert collection == "base-models"
    assert item_id == "meta-model"
    assert props["fair:coverage"] == "Nepal"
    assert props["description"] == "Synced"
    mock_get.assert_called_once_with("base-models", "meta-model")
    validated = mock_validate.call_args.args[0]
    assert isinstance(validated, pystac.Item)
    assert validated.properties["fair:coverage"] == "Nepal"


_DATACUBE_SCHEMA = "https://stac-extensions.github.io/datacube/v2.3.0/schema.json"


@patch("modelregistry.views.patch_item")
@patch("modelregistry.views.get_item", side_effect=_stac_item)
@patch("fair.stac.validators.validate_item", return_value=[])
def test_base_model_stac_patch_adds_extension_before_validating(
    mock_validate, mock_get, mock_set, admin_user: OsmUser
) -> None:
    model = BaseModel.objects.create(name="meta-model", user=admin_user, stac_item_id="meta-model")
    variables = {"class": {"dimensions": ["features"], "type": "data", "values": [1]}}
    resp = _client(admin_user).patch(
        f"/api/v1/base-models/{model.id}/stac/",
        {"properties": {"cube:variables": variables}, "stac_extensions": [_DATACUBE_SCHEMA]},
        format="json",
    )
    assert resp.status_code == 200
    validated = mock_validate.call_args.args[0]
    assert _DATACUBE_SCHEMA in validated.stac_extensions
    assert validated.properties["cube:variables"] == variables
    assert mock_set.call_args.kwargs["stac_extensions"] == [_DATACUBE_SCHEMA]


@patch("modelregistry.views.patch_item")
@patch("modelregistry.views.get_item", side_effect=_stac_item)
def test_base_model_stac_patch_rejects_extension_from_other_hosts(
    mock_get, mock_set, admin_user: OsmUser
) -> None:
    model = BaseModel.objects.create(name="meta-model", user=admin_user, stac_item_id="meta-model")
    resp = _client(admin_user).patch(
        f"/api/v1/base-models/{model.id}/stac/",
        {
            "properties": {"title": "x"},
            "stac_extensions": [
                "https://example.com/schema.json",
                "https://stac-extensions.github.io.evil.com/datacube/schema.json",
            ],
        },
        format="json",
    )
    assert resp.status_code == 400
    mock_get.assert_not_called()
    mock_set.assert_not_called()


@patch("modelregistry.views.patch_item")
@patch("modelregistry.views.get_item", side_effect=_stac_item)
@patch("fair.stac.validators.validate_item", return_value=["mlm:tasks is a required property"])
def test_base_model_stac_patch_rejects_invalid_merge(
    mock_validate, mock_get, mock_set, admin_user: OsmUser
) -> None:
    model = BaseModel.objects.create(name="meta-model", user=admin_user, stac_item_id="meta-model")
    resp = _client(admin_user).patch(
        f"/api/v1/base-models/{model.id}/stac/", {"properties": {"title": "x"}}, format="json"
    )
    assert resp.status_code == 400
    mock_set.assert_not_called()


def _stac_item_with_model_asset(*_: object) -> pystac.Item:
    item = _stac_item()
    item.add_asset(
        "model",
        pystac.Asset(
            href="https://example.com/model.ckpt",
            media_type="application/octet-stream",
            roles=["mlm:model", "mlm:weights"],
        ),
    )
    return item


@patch("modelregistry.views.patch_item")
@patch("modelregistry.views.get_item", side_effect=_stac_item_with_model_asset)
@patch("fair.stac.validators.validate_item", return_value=[])
def test_base_model_stac_patch_merges_asset_fields_and_adds_assets(
    mock_validate, mock_get, mock_set, admin_user: OsmUser
) -> None:
    model = BaseModel.objects.create(name="meta-model", user=admin_user, stac_item_id="meta-model")
    assets = {
        "model": {"href": "https://example.com/model.onnx", "mlm:artifact_type": "onnx"},
        "checkpoint": {"href": "https://example.com/model.ckpt", "roles": ["mlm:checkpoint"]},
    }
    resp = _client(admin_user).patch(
        f"/api/v1/base-models/{model.id}/stac/", {"assets": assets}, format="json"
    )
    assert resp.status_code == 200
    validated = mock_validate.call_args.args[0]
    model_asset = validated.assets["model"].to_dict()
    assert model_asset["href"] == "https://example.com/model.onnx"
    assert model_asset["mlm:artifact_type"] == "onnx"
    assert model_asset["roles"] == ["mlm:model", "mlm:weights"]
    assert validated.assets["checkpoint"].href == "https://example.com/model.ckpt"
    assert mock_set.call_args.kwargs["assets"] == assets


@pytest.mark.parametrize(
    "fields",
    [{"roles": ["mlm:checkpoint"]}, {"href": None}, {"href": 7}],
)
@patch("modelregistry.views.patch_item")
@patch("modelregistry.views.get_item", side_effect=_stac_item)
def test_base_model_stac_patch_rejects_an_asset_without_a_string_href(
    mock_get, mock_set, fields: dict, admin_user: OsmUser
) -> None:
    model = BaseModel.objects.create(name="meta-model", user=admin_user, stac_item_id="meta-model")
    resp = _client(admin_user).patch(
        f"/api/v1/base-models/{model.id}/stac/",
        {"assets": {"checkpoint": fields}},
        format="json",
    )
    assert resp.status_code == 400
    assert "href" in str(resp.json())
    mock_set.assert_not_called()


def test_base_model_stac_patch_requires_properties_or_assets(admin_user: OsmUser) -> None:
    model = BaseModel.objects.create(name="meta-model", user=admin_user, stac_item_id="meta-model")
    resp = _client(admin_user).patch(
        f"/api/v1/base-models/{model.id}/stac/", {"stac_extensions": []}, format="json"
    )
    assert resp.status_code == 400
    assert "Provide properties, assets, or both." in str(resp.json())


@pytest.mark.parametrize(
    "assets",
    [
        ["model"],
        {},
        {"model": {}},
        {"model": "https://example.com/model.onnx"},
    ],
)
@patch("modelregistry.views.patch_item")
@patch("modelregistry.views.get_item", side_effect=_stac_item_with_model_asset)
def test_base_model_stac_patch_rejects_malformed_assets(
    mock_get, mock_set, assets: object, admin_user: OsmUser
) -> None:
    model = BaseModel.objects.create(name="meta-model", user=admin_user, stac_item_id="meta-model")
    resp = _client(admin_user).patch(
        f"/api/v1/base-models/{model.id}/stac/", {"assets": assets}, format="json"
    )
    assert resp.status_code == 400
    mock_get.assert_not_called()
    mock_set.assert_not_called()


@patch("modelregistry.views.patch_item")
@patch("modelregistry.views.get_item", side_effect=_stac_item_with_model_asset)
@patch("fair.stac.validators.validate_item", return_value=["mlm:artifact_type is required"])
def test_base_model_stac_patch_does_not_write_an_invalid_asset_merge(
    mock_validate, mock_get, mock_set, admin_user: OsmUser
) -> None:
    model = BaseModel.objects.create(name="meta-model", user=admin_user, stac_item_id="meta-model")
    resp = _client(admin_user).patch(
        f"/api/v1/base-models/{model.id}/stac/",
        {"assets": {"model": {"href": "https://example.com/model.onnx"}}},
        format="json",
    )
    assert resp.status_code == 400
    mock_set.assert_not_called()


@pytest.mark.django_db
def test_set_item_properties_publishes_merged_assets() -> None:
    from shared.integrations import stac

    backend = MagicMock()
    backend.get_item.return_value = _stac_item_with_model_asset()
    backend.publish_item.side_effect = lambda collection, item: item
    with patch.object(stac, "_backend", return_value=backend):
        stac.patch_item(
            "base-models",
            "meta-model",
            {"title": "New"},
            assets={"model": {"mlm:artifact_type": "onnx"}},
        )
    published = backend.publish_item.call_args.args[1]
    assert published.properties["title"] == "New"
    assert published.assets["model"].href == "https://example.com/model.ckpt"
    assert published.assets["model"].extra_fields["mlm:artifact_type"] == "onnx"


def test_base_model_stac_patch_rejects_empty_properties(admin_user: OsmUser) -> None:
    model = BaseModel.objects.create(name="meta-model", user=admin_user, stac_item_id="meta-model")
    resp = _client(admin_user).patch(
        f"/api/v1/base-models/{model.id}/stac/", {"properties": {}}, format="json"
    )
    assert resp.status_code == 400


def test_base_model_stac_patch_requires_published_item(admin_user: OsmUser) -> None:
    model = BaseModel.objects.create(name="meta-model", user=admin_user)
    resp = _client(admin_user).patch(
        f"/api/v1/base-models/{model.id}/stac/", {"properties": {"title": "x"}}, format="json"
    )
    assert resp.status_code == 409


def test_base_model_stac_patch_requires_admin(user: OsmUser) -> None:
    model = BaseModel.objects.create(name="meta-model", user=user, stac_item_id="meta-model")
    resp = _client(user).patch(
        f"/api/v1/base-models/{model.id}/stac/", {"properties": {"title": "x"}}, format="json"
    )
    assert resp.status_code == 403


def test_register_task_infra_error_records_infrastructure_message(admin_user: OsmUser) -> None:
    base_model = BaseModel.objects.create(name="dino", user=admin_user)
    with patch("modelregistry.tasks.for_user") as mock_for_user:
        mock_for_user.return_value.register_base_model.side_effect = TimeoutError("connect timeout")
        with pytest.raises(TimeoutError):
            register_base_model.func(base_model_id=base_model.id, stac_item=VALID_ITEM)
    base_model.refresh_from_db()
    assert base_model.status == BaseModel.Status.FAILED
    assert "infrastructure" in base_model.error.lower()


def test_register_task_user_error_keeps_raw_message(admin_user: OsmUser) -> None:
    base_model = BaseModel.objects.create(name="dino", user=admin_user)
    with patch("modelregistry.tasks.for_user") as mock_for_user:
        mock_for_user.return_value.register_base_model.side_effect = ValueError("bad weights url")
        with pytest.raises(ValueError):
            register_base_model.func(base_model_id=base_model.id, stac_item=VALID_ITEM)
    base_model.refresh_from_db()
    assert base_model.status == BaseModel.Status.FAILED
    assert base_model.error == "bad weights url"


def test_is_infra_error_walks_cause_chain() -> None:
    from modelregistry.tasks import _is_infra_error

    try:
        try:
            raise TimeoutError("[Errno 110] Connection timed out")
        except TimeoutError as root:
            raise RuntimeError("knative install check failed") from root
    except RuntimeError as wrapped:
        assert _is_infra_error(wrapped) is True
    assert _is_infra_error(ValueError("stac item missing mlm:name")) is False


def test_is_infra_error_matches_urllib3_style_name() -> None:
    from modelregistry.tasks import _is_infra_error

    class MaxRetryError(Exception):  # not an OSError subclass: matched by name only
        pass

    assert _is_infra_error(MaxRetryError("pool timed out")) is True


def test_local_model_stac_patch_requires_admin(user: OsmUser) -> None:
    base = BaseModel.objects.create(name="base-lm", user=user, stac_item_id="base-lm")
    model = LocalModel.objects.create(name="lm", base_model=base, user=user, stac_item_id="lm")
    resp = _client(user).patch(
        f"/api/v1/local-models/{model.id}/stac/", {"properties": {"title": "x"}}, format="json"
    )
    assert resp.status_code == 403


def test_base_model_stac_patch_rejects_identity_keys(admin_user: OsmUser) -> None:
    model = BaseModel.objects.create(name="meta-model", user=admin_user, stac_item_id="meta-model")
    resp = _client(admin_user).patch(
        f"/api/v1/base-models/{model.id}/stac/",
        {"properties": {"mlm:name": "renamed", "description": "ok"}},
        format="json",
    )
    assert resp.status_code == 400


def _admin_action(admin_user: OsmUser, queryset) -> list[str]:
    from django.contrib.admin.sites import AdminSite
    from django.contrib.messages.storage.fallback import FallbackStorage
    from django.test import RequestFactory

    from modelregistry.admin import BaseModelAdmin

    request = RequestFactory().post("/")
    request.user = admin_user
    request.session = {}
    storage = FallbackStorage(request)
    request._messages = storage
    BaseModelAdmin(BaseModel, AdminSite()).register_in_stac(request, queryset)
    return [str(m) for m in storage]


@patch("modelregistry.tasks.register_base_model")
@patch("shared.integrations.stac.get_item")
def test_admin_reregister_enqueues_full_stac_item(mock_get, mock_task, admin_user: OsmUser) -> None:
    item = _stac_item_dict()
    item["assets"]["source-code"] = SOURCE_CODE
    mock_get.return_value = pystac.Item.from_dict(item)
    base = BaseModel.objects.create(name="m", user=admin_user, stac_item_id=item["id"])

    _admin_action(admin_user, BaseModel.objects.filter(id=base.id))

    enqueued = mock_task.enqueue.call_args.kwargs["stac_item"]
    assert enqueued["id"] == item["id"] and enqueued["type"] == "Feature"
    pystac.Item.from_dict(enqueued)  # a real item, unlike the cached facet
    base.refresh_from_db()
    assert base.status == BaseModel.Status.REGISTERING


@patch("modelregistry.tasks.register_base_model")
@patch("shared.integrations.stac.get_item")
def test_admin_reregister_skips_unbundled_pipeline(mock_get, mock_task, admin_user: OsmUser) -> None:
    item = _stac_item_dict()
    item["assets"]["source-code"] = {
        "href": "https://example.com/src",
        "mlm:entrypoint": "json:loads",
    }
    mock_get.return_value = pystac.Item.from_dict(item)
    base = BaseModel.objects.create(name="m", user=admin_user, stac_item_id=item["id"])

    messages = _admin_action(admin_user, BaseModel.objects.filter(id=base.id))

    mock_task.enqueue.assert_not_called()
    assert any("entrypoint" in m for m in messages)


@pytest.mark.parametrize("path", ["base-models", "local-models"])
def test_models_can_be_sorted_by_stars(user: OsmUser, path: str) -> None:
    base = BaseModel.objects.create(name="base", stac_item_id="base", user=user)
    names = ["quiet", "popular"]
    for name in names:
        model = (
            BaseModel.objects.create(name=name, stac_item_id=name, user=user)
            if path == "base-models"
            else LocalModel.objects.create(name=name, base_model=base, stac_item_id=name, user=user)
        )
        model.status = "active"
        model.visibility = "public"
        model.save()
    for osm_id in (7001, 7002):
        Star.objects.create(target_id="popular", user=OsmUser.objects.create(osm_id=osm_id, username=str(osm_id)))

    def order(ordering: str) -> list[str]:
        rows = _client(user).get(f"/api/v1/{path}/?ordering={ordering}").json()["results"]
        return [row["name"] for row in rows if row["name"] in names]

    assert (order("-star_count"), order("star_count")) == (["popular", "quiet"], ["quiet", "popular"])

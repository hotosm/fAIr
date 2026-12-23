import json

import pytest
from rest_framework.test import APIClient

from accounts.models import OsmUser
from feedback.models import Feedback
from modelregistry.models import BaseModel, LocalModel
from predictions.models import Prediction

URL = "/api/v1/feedback/"
TREE = {"type": "Point", "coordinates": [-13.298, 8.494]}
FREETOWN_BBOX = "-13.30,8.49,-13.29,8.50"


def _feature(action: str = "accept", stac_id: str = "unet-tree-segmentation") -> dict:
    return {
        "type": "Feature",
        "geometry": TREE,
        "properties": {"stac_id": stac_id, "action": action, "comments": "", "config": {}},
    }


def _client_for(user: OsmUser) -> APIClient:
    client = APIClient()
    client.force_authenticate(user=user)
    return client


@pytest.fixture(autouse=True)
def models(admin_user: OsmUser) -> None:
    for stac_id in ["unet-tree-segmentation", "dinov3s-buildings"]:
        BaseModel.objects.create(name=stac_id, stac_item_id=stac_id, user=admin_user)


def test_signed_out_caller_is_refused(anon_client, db) -> None:
    assert anon_client.post(URL, _feature(), format="json").status_code == 401
    assert anon_client.get(URL).status_code == 401


def test_create_records_the_caller_as_owner(client, user) -> None:
    response = client.post(URL, _feature("reject"), format="json")

    assert response.status_code == 201
    properties = response.json()["properties"]
    assert properties["action"] == "reject"
    assert properties["user"] == {"osm_id": user.osm_id, "username": user.username}
    assert Feedback.objects.get(id=properties["id"]).user == user


def test_list_filters_by_model_user_and_bbox(client, admin_client, user, other_user) -> None:
    client.post(URL, _feature(), format="json")
    client.post(URL, _feature(stac_id="dinov3s-buildings"), format="json")
    _client_for(other_user).post(URL, _feature(), format="json")
    far_away = _feature()
    far_away["geometry"] = {"type": "Point", "coordinates": [85.3, 27.7]}
    client.post(URL, far_away, format="json")

    response = admin_client.get(
        URL,
        {
            "stac_id": "unet-tree-segmentation",
            "user": user.osm_id,
            "in_bbox": FREETOWN_BBOX,
            "limit": 500,
        },
    )

    assert response.status_code == 200
    features = response.json()["results"]["features"]
    assert [feature["properties"]["user"]["osm_id"] for feature in features] == [user.osm_id]
    assert features[0]["properties"]["stac_id"] == "unet-tree-segmentation"


def test_owner_can_change_and_delete_a_mark(client) -> None:
    feedback_id = client.post(URL, _feature(), format="json").json()["properties"]["id"]

    patched = client.patch(
        f"{URL}{feedback_id}/", {"properties": {"action": "reject"}}, format="json"
    )
    assert patched.status_code == 200
    assert Feedback.objects.get(id=feedback_id).action == "reject"

    assert client.delete(f"{URL}{feedback_id}/").status_code == 204
    assert not Feedback.objects.filter(id=feedback_id).exists()


@pytest.mark.parametrize("method", ["patch", "delete"])
def test_model_owner_cannot_change_another_users_mark(client, other_user, method: str) -> None:
    feedback_id = client.post(URL, _feature(), format="json").json()["properties"]["id"]
    BaseModel.objects.filter(stac_item_id="unet-tree-segmentation").update(user=other_user)

    response = getattr(_client_for(other_user), method)(
        f"{URL}{feedback_id}/", {"properties": {"action": "reject"}}, format="json"
    )

    assert response.status_code == 403
    assert Feedback.objects.get(id=feedback_id).action == "accept"


@pytest.mark.parametrize(
    ("field", "value"),
    [
        ("stac_id", "no-such-model"),
        ("config", ["not", "an", "object"]),
        ("config", {"image_uri": "x" * 4081}),
        ("comments", "x" * 1001),
    ],
)
def test_invalid_properties_are_refused(client, field: str, value) -> None:
    feature = _feature()
    feature["properties"][field] = value

    response = client.post(URL, feature, format="json")

    assert response.status_code == 400
    assert list(response.json()["error"]["details"]) == [field]
    assert not Feedback.objects.exists()


def test_marks_are_visible_to_their_author_model_owner_and_admin(
    client, user, other_user, admin_user
) -> None:
    client.post(URL, _feature(), format="json")

    def visible_to(viewer: OsmUser) -> int:
        return len(_client_for(viewer).get(URL).json()["results"]["features"])

    assert visible_to(user) == 1
    assert visible_to(other_user) == 0
    assert visible_to(admin_user) == 1
    BaseModel.objects.filter(stac_item_id="unet-tree-segmentation").update(user=other_user)
    assert visible_to(other_user) == 1


def test_config_at_the_size_limit_is_accepted(client) -> None:
    feature = _feature()
    feature["properties"]["config"] = {"image_uri": "x" * 4080}

    assert client.post(URL, feature, format="json").status_code == 201


def test_local_model_owner_sees_marks_on_their_model(client, user, other_user) -> None:
    base = BaseModel.objects.get(stac_item_id="unet-tree-segmentation")
    LocalModel.objects.create(
        name="my-trees", base_model=base, stac_item_id="my-trees-v1", user=other_user
    )

    assert client.post(URL, _feature(stac_id="my-trees-v1"), format="json").status_code == 201
    features = _client_for(other_user).get(URL).json()["results"]["features"]
    assert [feature["properties"]["user"]["osm_id"] for feature in features] == [user.osm_id]


def _prediction(owner: OsmUser, visibility: str = "private") -> Prediction:
    return Prediction.objects.create(
        local_model_stac_id="unet-tree-segmentation",
        imagery={"image": "https://tiles.example/{z}/{x}/{y}.png"},
        primary_input="image",
        geometry=TREE,
        zoom=19,
        user=owner,
        visibility=visibility,
    )


def _mark_on(prediction_id, stac_id: str = "unet-tree-segmentation") -> dict:
    feature = _feature(stac_id=stac_id)
    feature["properties"]["config"] = {"prediction_id": prediction_id, "zoom": 19}
    return feature


def test_mark_on_own_map_request_is_saved(client, user) -> None:
    prediction = _prediction(user)

    response = client.post(URL, _mark_on(prediction.id), format="json")

    assert response.status_code == 201
    assert response.json()["properties"]["config"]["prediction_id"] == prediction.id


def test_mark_on_public_map_request_of_another_user_is_saved(client, other_user) -> None:
    prediction = _prediction(other_user, visibility="public")

    assert client.post(URL, _mark_on(prediction.id), format="json").status_code == 201


def test_mark_with_a_null_map_request_is_kept_unlinked(client) -> None:
    response = client.post(URL, _mark_on(None), format="json")

    assert response.status_code == 201
    assert Feedback.objects.get().config == {"prediction_id": None, "zoom": 19}


@pytest.mark.parametrize(
    "case", ["missing", "private-of-other", "other-model", "not-an-integer", "boolean"]
)
def test_mark_with_a_bogus_map_request_is_refused(client, user, other_user, case: str) -> None:
    mine = _prediction(user)
    prediction_id, stac_id = {
        "missing": (mine.id + 1000, "unet-tree-segmentation"),
        "private-of-other": (_prediction(other_user).id, "unet-tree-segmentation"),
        "other-model": (mine.id, "dinov3s-buildings"),
        "not-an-integer": (str(mine.id), "unet-tree-segmentation"),
        "boolean": (True, "unet-tree-segmentation"),
    }[case]

    response = client.post(URL, _mark_on(prediction_id, stac_id), format="json")

    assert response.status_code == 400
    assert "config" in response.json()["error"]["details"]
    assert not Feedback.objects.exists()


def test_patch_cannot_move_a_mark_to_a_bogus_map_request(client, user, other_user) -> None:
    mark = client.post(URL, _mark_on(_prediction(user).id), format="json").json()
    hidden = _prediction(other_user)

    response = client.patch(
        f"{URL}{mark['properties']['id']}/",
        {"properties": {"config": {"prediction_id": hidden.id}}},
        format="json",
    )

    assert response.status_code == 400
    assert Feedback.objects.get().config["prediction_id"] != hidden.id


def test_list_filters_by_config_keys(client, user) -> None:
    first, second = _prediction(user), _prediction(user)
    client.post(URL, _mark_on(first.id), format="json")
    client.post(URL, _mark_on(second.id), format="json")
    client.post(URL, _feature(), format="json")

    response = client.get(URL, {"config": json.dumps({"prediction_id": first.id})})

    assert response.status_code == 200
    features = response.json()["results"]["features"]
    assert [feature["properties"]["config"]["prediction_id"] for feature in features] == [first.id]


@pytest.mark.parametrize(
    "value",
    [
        "{not json",
        "[1, 2]",
        "94",
        '{"a": NaN}',
        '{"prediction_id": 1e400}',
        '{"a": "\\u0000"}',
    ],
)
def test_config_filter_that_is_not_a_valid_json_object_is_refused(client, value: str) -> None:
    response = client.get(URL, {"config": value})

    assert response.status_code == 400
    assert "config" in response.json()["error"]["details"]


def test_patch_cannot_move_a_mark_to_another_model(client, user) -> None:
    mark = client.post(URL, _mark_on(_prediction(user).id), format="json").json()

    response = client.patch(
        f"{URL}{mark['properties']['id']}/",
        {"properties": {"stac_id": "dinov3s-buildings"}},
        format="json",
    )

    assert response.status_code == 400
    assert Feedback.objects.get().stac_id == "unet-tree-segmentation"


def test_admin_can_mark_another_users_private_map_request(admin_client, other_user) -> None:
    prediction = _prediction(other_user)

    assert admin_client.post(URL, _mark_on(prediction.id), format="json").status_code == 201


def test_deeply_nested_config_filter_is_answered(client) -> None:
    deep = '{"a": ' + "[" * 3000 + "]" * 3000 + "}"

    response = client.get(URL, {"config": deep})

    assert response.status_code == 200
    assert response.json()["results"]["features"] == []


BULK_URL = f"{URL}bulk/"


def _bulk(prediction_id: int, geometries: list, ids: list | None = None, action="reject") -> dict:
    return {
        "stac_id": "unet-tree-segmentation",
        "action": action,
        "config": {"prediction_id": prediction_id},
        "geometries": geometries,
        "ids": ids or [],
    }


def _point(x: float) -> dict:
    return {"type": "Point", "coordinates": [-13.298 + x / 1000, 8.494]}


def test_bulk_creates_new_marks_and_updates_existing_ones(client, user) -> None:
    prediction = _prediction(user)
    existing = client.post(URL, _mark_on(prediction.id), format="json").json()

    response = client.post(
        BULK_URL,
        _bulk(prediction.id, [_point(1), _point(2)], [existing["properties"]["id"]]),
        format="json",
    )

    assert response.status_code == 201
    assert response.json() == {"created": 2, "updated": 1}
    marks = Feedback.objects.filter(config__prediction_id=prediction.id)
    assert marks.count() == 3
    assert set(marks.values_list("action", flat=True)) == {"reject"}
    assert set(marks.values_list("user", flat=True)) == {user.osm_id}


def test_bulk_refuses_another_users_mark(client, user, other_user) -> None:
    prediction = _prediction(user, visibility="public")
    theirs = _client_for(other_user).post(URL, _mark_on(prediction.id), format="json").json()

    response = client.post(
        BULK_URL, _bulk(prediction.id, [_point(1)], [theirs["properties"]["id"]]), format="json"
    )

    assert response.status_code == 400
    assert Feedback.objects.get(id=theirs["properties"]["id"]).action == "accept"
    assert Feedback.objects.count() == 1


def test_bulk_refuses_a_bogus_map_request(client, other_user) -> None:
    hidden = _prediction(other_user)

    response = client.post(BULK_URL, _bulk(hidden.id, [_point(1)]), format="json")

    assert response.status_code == 400
    assert not Feedback.objects.exists()


def test_bulk_accepts_exactly_the_cap(client, user) -> None:
    prediction = _prediction(user)

    response = client.post(
        BULK_URL, _bulk(prediction.id, [_point(i) for i in range(500)]), format="json"
    )

    assert response.status_code == 201
    assert Feedback.objects.count() == 500


def test_bulk_updates_by_id_alone(client, user) -> None:
    prediction = _prediction(user)
    mark = client.post(URL, _mark_on(prediction.id), format="json").json()

    response = client.post(
        BULK_URL, _bulk(prediction.id, [], [mark["properties"]["id"]]), format="json"
    )

    assert response.json() == {"created": 0, "updated": 1}
    assert Feedback.objects.get().action == "reject"


def test_bulk_refuses_a_mark_on_another_model_and_saves_nothing(client, user) -> None:
    prediction = _prediction(user)
    elsewhere = client.post(URL, _feature(stac_id="dinov3s-buildings"), format="json").json()

    response = client.post(
        BULK_URL,
        _bulk(prediction.id, [_point(1)], [elsewhere["properties"]["id"]]),
        format="json",
    )

    assert response.status_code == 400
    assert Feedback.objects.get().action == "accept"


def test_bulk_keeps_a_self_intersecting_polygon_as_single_marks_do(client, user) -> None:
    prediction = _prediction(user)
    bowtie = {"type": "Polygon", "coordinates": [[[0, 0], [1, 1], [1, 0], [0, 1], [0, 0]]]}

    response = client.post(BULK_URL, _bulk(prediction.id, [bowtie]), format="json")

    assert response.status_code == 201
    assert Feedback.objects.get().geom.geom_type == "Polygon"


@pytest.mark.parametrize("count", [0, 501])
def test_bulk_refuses_empty_and_oversized_requests(client, user, count: int) -> None:
    prediction = _prediction(user)

    response = client.post(
        BULK_URL, _bulk(prediction.id, [_point(i) for i in range(count)]), format="json"
    )

    assert response.status_code == 400
    assert not Feedback.objects.exists()


def test_bulk_needs_sign_in(anon_client, db) -> None:
    assert anon_client.post(BULK_URL, {}, format="json").status_code == 401

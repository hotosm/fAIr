import xml.etree.ElementTree as ET
from unittest.mock import MagicMock, patch

import pystac
import pytest
from django.contrib.gis.geos import Polygon
from rest_framework.test import APIClient

from accounts.models import OsmUser
from datasets.models import AOI, Dataset
from modelregistry.models import BaseModel, LocalModel
from predictions.models import Prediction
from shared.enums import Visibility
from stars.models import Star
from trainings.models import TrainingRunRef

DATASETS = "/api/v1/datasets/"


def _dataset(user: OsmUser, stac_id: str, **fields) -> Dataset:
    return Dataset.objects.create(
        **{
            "stac_id": stac_id,
            "title": stac_id,
            "imagery": {"image": "https://tiles.example/{z}/{x}/{y}.png"},
            "primary_input": "image",
            "status": Dataset.Status.BUILT,
            "visibility": Visibility.PUBLIC,
            "user": user,
            **fields,
        }
    )


def _titles(api: APIClient, **query) -> list[str]:
    return [row["title"] for row in api.get(DATASETS, query).json()["results"]]


def test_ordering_by_pinned_then_starred_then_newest(
    client: APIClient, anon_client: APIClient, user: OsmUser, other_user: OsmUser
) -> None:
    _dataset(user, "own")
    _dataset(other_user, "pinned", is_pinned=True)
    _dataset(other_user, "starred")
    _dataset(other_user, "older")
    _dataset(other_user, "newer")
    Star.objects.create(target_id="starred", user=other_user)
    ordering = "-is_pinned,-star_count,-created_at"

    assert _titles(client) == ["newer", "older", "starred", "pinned", "own"]
    assert _titles(anon_client, is_pinned="true") == ["pinned"]
    assert _titles(client, ordering=ordering) == ["pinned", "starred", "newer", "older", "own"]
    assert _titles(anon_client, ordering=ordering) == ["pinned", "starred", "newer", "older", "own"]


def test_latest_hides_a_dataset_only_once_a_newer_version_is_public(
    anon_client: APIClient, user: OsmUser
) -> None:
    _dataset(user, "v1", title="Trees")
    v2 = _dataset(user, "v2", title="Trees", visibility=Visibility.PRIVATE)

    before = anon_client.get(DATASETS, {"latest": "true"}).json()["results"]
    v2.visibility = Visibility.PUBLIC
    v2.save()
    after = anon_client.get(DATASETS, {"latest": "true"}).json()["results"]

    assert [row["stac_id"] for row in before] == ["v1"]
    assert [row["stac_id"] for row in after] == ["v2"]
    assert len(_titles(anon_client)) == 2


def test_listed_hides_other_peoples_private_datasets_from_an_admin(
    admin_client: APIClient, admin_user: OsmUser, user: OsmUser
) -> None:
    _dataset(user, "public")
    _dataset(user, "private", visibility=Visibility.PRIVATE)
    _dataset(admin_user, "own private", visibility=Visibility.PRIVATE)

    assert set(_titles(admin_client)) == {"public", "private", "own private"}
    assert set(_titles(admin_client, listed="true")) == {"public", "own private"}


@pytest.mark.parametrize("kind", ["datasets", "predictions"])
def test_only_admins_get_other_peoples_private_rows(
    kind: str,
    client: APIClient,
    anon_client: APIClient,
    admin_client: APIClient,
    user: OsmUser,
    other_user: OsmUser,
) -> None:
    def private_row(owner: OsmUser) -> int:
        if kind == "datasets":
            return _dataset(owner, owner.username, visibility=Visibility.PRIVATE).pk
        return Prediction.objects.create(
            user=owner,
            local_model_stac_id="trees",
            imagery={"image": "https://t.example"},
            primary_input="image",
            geometry={"type": "Point", "coordinates": [85.5, 27.6]},
            zoom=19,
        ).pk

    own, others = private_row(user), private_row(other_user)

    def ids(api: APIClient) -> set[int]:
        query = {"listed": "false", "visibility": "private"}
        return {row["id"] for row in api.get(f"/api/v1/{kind}/", query).json()["results"]}

    assert ids(client) == {own}
    assert ids(anon_client) == set()
    assert ids(admin_client) == {own, others}


def test_models_count_counts_each_published_model_once(
    anon_client: APIClient, user: OsmUser
) -> None:
    dataset = _dataset(user, "trees")
    base = BaseModel.objects.create(name="base", stac_item_id="base", user=user)
    for name, stac_id, visibility in (
        ("published", "m1", Visibility.PUBLIC),
        ("private", "m2", Visibility.PRIVATE),
        ("never-published", "", Visibility.PUBLIC),
    ):
        model = LocalModel.objects.create(
            name=name, stac_item_id=stac_id, visibility=visibility, base_model=base, user=user
        )
        for run in range(2):
            TrainingRunRef.objects.create(
                zenml_run_id=f"{name}-{run}",
                local_model=model,
                base_model_stac_id="base",
                dataset=dataset,
                user=user,
            )

    assert anon_client.get(f"{DATASETS}{dataset.id}/").json()["models_count"] == 1
    models = anon_client.get("/api/v1/local-models/", {"runs__dataset": dataset.id}).json()
    assert [(row["name"], row["run_count"]) for row in models["results"]] == [("published", 2)]


def test_map_points_are_the_centres_of_the_visible_datasets(
    anon_client: APIClient, user: OsmUser
) -> None:
    dataset = _dataset(user, "trees")
    _dataset(user, "private", visibility=Visibility.PRIVATE)
    for west in (0, 2):
        square = Polygon(((west, 0), (west, 2), (west + 2, 2), (west + 2, 0), (west, 0)), srid=4326)
        AOI.objects.create(dataset=dataset, geom=square, user=user)
    without_area = _dataset(user, "no-area")

    features = anon_client.get(f"{DATASETS}centroid/").json()["features"]

    points = {feature["properties"]["id"]: feature["geometry"] for feature in features}
    assert points == {
        dataset.id: {"type": "Point", "coordinates": [2.0, 1.0]},
        without_area.id: None,
    }


@patch("datasets.views.set_item_property")
def test_pinning_writes_the_row_and_stac(mock_set, client, admin_client, user: OsmUser) -> None:
    dataset = _dataset(user, "trees")
    mock_set.return_value = {}

    assert client.patch(f"{DATASETS}{dataset.id}/pin/", {"is_pinned": True}).status_code == 403
    response = admin_client.patch(f"{DATASETS}{dataset.id}/pin/", {"is_pinned": True})

    dataset.refresh_from_db()
    assert response.json()["is_pinned"] is dataset.is_pinned is True
    mock_set.assert_called_once_with("datasets", "trees", "fair:pinned", True)


@pytest.mark.parametrize(
    ("geometry_type", "symbol"),
    [("point", "SimpleMarker"), ("line", "SimpleLine"), ("polygon", "SimpleFill")],
)
@patch("datasets.views.get_dataset")
def test_the_qgis_file_holds_the_labels_over_each_imagery(
    mock_item, anon_client: APIClient, user: OsmUser, settings, geometry_type: str, symbol: str
) -> None:
    mock_item.return_value = MagicMock(
        spec=pystac.Item, properties={"keywords": ["building", geometry_type]}
    )
    imagery = {
        "post": "https://t.example/post/{z}/{x}/{y}?a=1&b=2",
        "pre": "https://t.example/pre/{z}/{x}/{y}",
    }
    dataset = _dataset(user, "damage", imagery=imagery, primary_input="post")

    text = anon_client.get(f"{DATASETS}{dataset.id}/layers.qlr").content.decode()

    assert f"/vsicurl/{settings.API_BASE_URL}/datasets/{dataset.id}/labels.geojson" in text
    assert symbol in text
    assert "url=https://t.example/post/{z}/{x}/{y}%3Fa%3D1%26b%3D2" in text
    assert "zmax=24" in text
    assert "Imagery, pre" in text
    systems = ET.fromstring(text).findall("maplayers/maplayer/srs/spatialrefsys")
    assert [(system.findtext("srsid"), system.findtext("authid")) for system in systems] == [
        ("3452", "EPSG:4326"),
        ("3857", "EPSG:3857"),
        ("3857", "EPSG:3857"),
    ]


@patch("datasets.views.get_dataset")
def test_the_qgis_file_holds_one_labels_layer_per_geometry_type(
    mock_item, anon_client: APIClient, user: OsmUser
) -> None:
    mock_item.return_value = MagicMock(
        spec=pystac.Item, properties={"keywords": ["tree", "polygon", "point"]}
    )
    dataset = _dataset(user, "trees")

    root = ET.fromstring(anon_client.get(f"{DATASETS}{dataset.id}/layers.qlr").content)

    vectors = root.findall("maplayers/maplayer[@type='vector']")
    assert [(v.findtext("layername"), v.findtext("datasource").split("|")[1]) for v in vectors] == [
        ("Labels, point", "geometrytype=Point"),
        ("Labels, polygon", "geometrytype=Polygon"),
    ]


@pytest.mark.parametrize("path", ["labels.geojson", "layers.qlr"])
def test_a_private_or_unbuilt_dataset_has_no_public_files(
    anon_client, client, user: OsmUser, path: str
) -> None:
    private = _dataset(user, "private", visibility=Visibility.PRIVATE)
    building = _dataset(user, "building", status=Dataset.Status.BUILDING)

    assert anon_client.get(f"{DATASETS}{private.id}/{path}").status_code == 404
    assert client.get(f"{DATASETS}{building.id}/{path}").status_code == 409


@patch("datasets.views.presigned_get_url", return_value="https://signed.example/labels")
def test_labels_geojson_redirects_to_the_stored_file(
    mock_presign, anon_client, user: OsmUser
) -> None:
    dataset = _dataset(user, "trees")

    response = anon_client.get(f"{DATASETS}{dataset.id}/labels.geojson")

    assert response["Location"] == "https://signed.example/labels"
    assert mock_presign.call_args.args[0].endswith("trees/labels/labels.geojson")


@patch("shared.integrations.stac.httpx.post")
def test_searching_a_hashtag_finds_datasets_by_their_stac_keywords(
    mock_post, anon_client: APIClient, user: OsmUser
) -> None:
    for stac_id in ("flood", "flood-roads", "other"):
        _dataset(user, stac_id)
    mock_post.return_value.json.return_value = {
        "features": [{"id": "flood"}, {"id": "flood-roads"}]
    }

    assert _titles(anon_client, search="#NepalFlood roads") == ["flood-roads"]
    search = mock_post.call_args.kwargs["json"]
    assert search["filter"]["args"] == [{"property": "keywords"}, ["#nepalflood"]]


@patch("shared.integrations.stac.httpx.post")
def test_hashtags_are_counted_over_the_datasets_the_caller_can_list(
    mock_post, anon_client: APIClient, user: OsmUser
) -> None:
    for stac_id in ("flood", "roads"):
        _dataset(user, stac_id)
    _dataset(user, "secret", visibility=Visibility.PRIVATE)
    mock_post.return_value.json.return_value = {
        "features": [
            {"id": "flood", "properties": {"keywords": ["building", "#nepal", "#flood"]}},
            {"id": "roads", "properties": {"keywords": ["#nepal"]}},
            {"id": "secret", "properties": {"keywords": ["#hidden"]}},
        ]
    }

    assert anon_client.get(f"{DATASETS}hashtags/").json() == [
        {"tag": "#nepal", "count": 2},
        {"tag": "#flood", "count": 1},
    ]
    assert anon_client.get(f"{DATASETS}hashtags/", {"search": "roads"}).json() == [
        {"tag": "#nepal", "count": 1}
    ]

from unittest.mock import MagicMock, patch

import httpx
import pystac
import pytest
from rest_framework.test import APIClient

from accounts.models import OsmUser
from predictions.models import Prediction
from shared.enums import Visibility
from shared.integrations.stac import LOCAL_MODELS_COLLECTION
from shared.storage import StoragePaths
from stars.models import Star

pytestmark = pytest.mark.usefixtures("write_result", "licensed_imagery")

IMAGERY = "https://tiles.example/{z}/{x}/{y}.png"
SQUARE = {"type": "Polygon", "coordinates": [[[0, 0], [2, 0], [2, 2], [0, 2], [0, 0]]]}


def _prediction(user: OsmUser, **fields) -> Prediction:
    return Prediction.objects.create(
        **{
            "local_model_stac_id": "model-1",
            "imagery": {"image": IMAGERY},
            "primary_input": "image",
            "geometry": SQUARE,
            "zoom": 19,
            "description": "Banepa buildings",
            "status": "completed",
            "results_ready": True,
            "feature_count": 7,
            "user": user,
            **fields,
        }
    )


@pytest.fixture
def stac(monkeypatch: pytest.MonkeyPatch) -> MagicMock:
    backend = MagicMock()
    model = pystac.Item(
        "model-1",
        None,
        None,
        None,
        {"title": "Sanur Buildings", "keywords": ["building", "polygon"]},
        start_datetime=pystac.utils.str_to_datetime("2026-01-01T00:00:00Z"),
        end_datetime=pystac.utils.str_to_datetime("2026-01-02T00:00:00Z"),
    )
    backend.item_exists.side_effect = lambda collection, _: collection == LOCAL_MODELS_COLLECTION
    backend.get_item.return_value = model
    backend.publish_item.side_effect = lambda _, item: item
    backend.item_href.side_effect = lambda collection, item: (
        f"collections/{collection}/items/{item}"
    )
    monkeypatch.setattr("shared.integrations.stac._backend", lambda: backend)
    return backend


def _url(prediction: Prediction, action: str) -> str:
    return f"/api/v1/predictions/{prediction.id}/{action}"


def test_publishing_lists_the_prediction_in_stac(
    client: APIClient, user: OsmUser, stac: MagicMock, settings
) -> None:
    prediction = _prediction(user)

    response = client.post(_url(prediction, "publish/"))

    assert response.json()["visibility"] == "public"
    collection, item = stac.publish_item.call_args.args
    base = f"{settings.API_BASE_URL}/predictions/{prediction.id}/result"
    assert (collection, item.id) == ("predictions", f"prediction-{prediction.id}")
    assert {key: asset.href for key, asset in item.assets.items()} == {
        "features": f"{base}.parquet",
        "features_geojson": f"{base}.geojson",
        "features_pmtiles": f"{base}.pmtiles",
    }
    assert item.assets["features"].extra_fields["table:row_count"] == 7
    assert item.get_single_link("xyz").target == IMAGERY
    assert item.get_single_link("derived_from").target == "collections/local-models/items/model-1"
    assert item.properties["keywords"] == ["building", "polygon"]
    assert item.bbox == [0, 0, 2, 2]


def test_publishing_records_the_license_note_hashtags_and_citation(
    client: APIClient, user: OsmUser, stac: MagicMock, settings
) -> None:
    imagery = "https://tiles.imagery.hotosm.org/raster/collections/openaerialmap/items/62d8/tiles/W"
    prediction = _prediction(
        user,
        description="Trishuli damage #NepalFlood",
        imagery={"image": imagery + "/{z}/{x}/{y}"},
    )

    body = {"license": "ODbL-1.0", "note": "Clouds hide the north."}
    client.post(_url(prediction, "publish/"), body, format="json")

    item = stac.publish_item.call_args.args[1]
    page = f"{settings.FRONTEND_URL}/datasets/predictions/{prediction.id}"
    assert item.properties["title"] == "Trishuli damage"
    assert item.properties["license"] == "ODbL-1.0"
    assert item.properties["description"] == "Clouds hide the north."
    assert item.properties["keywords"] == ["building", "polygon", "#nepalflood"]
    assert item.properties["sci:citation"] == (
        f"{user.username} ({prediction.submitted_at.year}). Trishuli damage. fAIr. {page}"
    )
    assert [link.target.rsplit("/", 1)[-1] for link in item.get_links("derived_from")] == [
        "model-1",
        "62d8",
    ]


def test_publishing_defaults_to_cc_by_and_refuses_an_unknown_license(
    client: APIClient, user: OsmUser, stac: MagicMock
) -> None:
    prediction = _prediction(user)

    unknown = client.post(_url(prediction, "publish/"), {"license": "mine"}, format="json")
    assert unknown.status_code == 400
    stac.publish_item.assert_not_called()

    client.post(_url(prediction, "publish/"))
    assert stac.publish_item.call_args.args[1].properties["license"] == "CC-BY-4.0"


@pytest.mark.parametrize(
    ("osm_id", "requested", "published"),
    [
        (5, None, "ODbL-1.0"),
        (5, "ODbL-1.0", "ODbL-1.0"),
        (5, "CC-BY-4.0", None),
        (None, "CC-BY-4.0", "CC-BY-4.0"),
    ],
)
def test_shapes_from_openstreetmap_are_only_published_under_odbl(
    client: APIClient, user: OsmUser, stac: MagicMock, write_result, osm_id, requested, published
) -> None:
    write_result(osm_id=osm_id)
    prediction = _prediction(user, visibility=Visibility.PRIVATE)

    body = {"license": requested} if requested else {}
    response = client.post(_url(prediction, "publish/"), body, format="json")

    if published:
        assert stac.publish_item.call_args.args[1].properties["license"] == published
        return
    assert response.status_code == 400
    prediction.refresh_from_db()
    assert prediction.visibility == Visibility.PRIVATE
    stac.publish_item.assert_not_called()


def test_a_result_without_features_lists_no_pmtiles(
    client: APIClient, user: OsmUser, stac: MagicMock
) -> None:
    client.post(_url(_prediction(user, feature_count=0), "publish/"))

    item = stac.publish_item.call_args.args[1]
    assert set(item.assets) == {"features", "features_geojson"}
    assert item.get_single_link("pmtiles") is None


def test_unpublishing_takes_the_prediction_out_of_stac(
    client: APIClient, user: OsmUser, stac: MagicMock
) -> None:
    prediction = _prediction(user, visibility=Visibility.PUBLIC)

    response = client.post(_url(prediction, "unpublish/"))

    assert response.json()["visibility"] == "private"
    stac.delete_item.assert_called_once_with("predictions", f"prediction-{prediction.id}")


def test_an_unfinished_prediction_cannot_be_published(
    client: APIClient, user: OsmUser, stac: MagicMock
) -> None:
    prediction = _prediction(user, status="running", results_ready=False)

    assert client.post(_url(prediction, "publish/")).status_code == 409
    prediction.refresh_from_db()
    assert prediction.visibility == Visibility.PRIVATE
    stac.publish_item.assert_not_called()


@pytest.mark.parametrize(
    ("action", "method", "before"),
    [
        ("publish/", "publish_item", Visibility.PRIVATE),
        ("unpublish/", "delete_item", Visibility.PUBLIC),
    ],
)
def test_a_stac_failure_keeps_the_visibility(
    client: APIClient, user: OsmUser, stac: MagicMock, action: str, method: str, before: str
) -> None:
    prediction = _prediction(user, visibility=before)
    getattr(stac, method).side_effect = httpx.ConnectError("down")
    client.raise_request_exception = False

    assert client.post(_url(prediction, action)).status_code == 500
    prediction.refresh_from_db()
    assert prediction.visibility == before


@pytest.mark.parametrize(
    ("extension", "key"),
    [
        ("parquet", StoragePaths.prediction_geoparquet_key),
        ("pmtiles", StoragePaths.prediction_pmtiles_key),
    ],
)
@patch("shared.storage.presigned_get_url", return_value="https://signed.example/file")
def test_result_files_have_a_public_link_only_once_published(
    mock_presign, anon_client: APIClient, user: OsmUser, extension: str, key
) -> None:
    private = _prediction(user)
    public = _prediction(user, visibility=Visibility.PUBLIC)

    response = anon_client.get(_url(public, f"result.{extension}"))

    assert response["Location"] == "https://signed.example/file"
    mock_presign.assert_called_once_with(key(public.id))
    assert anon_client.get(_url(private, f"result.{extension}")).status_code == 404


def test_only_an_admin_pins_and_only_a_published_prediction(
    client: APIClient, admin_client: APIClient, user: OsmUser, stac: MagicMock
) -> None:
    public, private = _prediction(user, visibility=Visibility.PUBLIC), _prediction(user)

    assert client.patch(_url(public, "pin/"), {"is_pinned": True}).status_code == 403
    assert admin_client.patch(_url(private, "pin/"), {"is_pinned": True}).status_code == 409
    response = admin_client.patch(_url(public, "pin/"), {"is_pinned": True})

    public.refresh_from_db()
    assert response.json()["is_pinned"] is public.is_pinned is True
    assert stac.publish_item.call_args.args[1].properties["fair:pinned"] is True

    client.post(_url(public, "unpublish/"))
    public.refresh_from_db()
    assert public.is_pinned is False


def test_ordering_by_pinned_then_starred_then_newest(
    client: APIClient, anon_client: APIClient, user: OsmUser, other_user: OsmUser
) -> None:
    public = {"visibility": Visibility.PUBLIC}
    own = _prediction(user, description="own")
    _prediction(other_user, description="pinned", is_pinned=True, **public)
    starred = _prediction(other_user, description="starred", **public)
    _prediction(other_user, description="older", **public)
    _prediction(other_user, description="newer", **public)
    Star.objects.create(target_id=starred.stac_id, user=user)
    query = {"ordering": "-is_pinned,-star_count,-submitted_at"}

    mine = client.get("/api/v1/predictions/", query).json()["results"]
    anonymous = anon_client.get("/api/v1/predictions/", query).json()["results"]

    assert [row["description"] for row in mine] == ["pinned", "starred", "newer", "older", "own"]
    assert [row["description"] for row in anonymous] == ["pinned", "starred", "newer", "older"]
    assert [row["is_starred"] for row in mine] == [False, True, False, False, False]
    assert mine[-1]["stac_id"] == own.stac_id


def test_map_points_are_the_centres_of_the_visible_predictions(
    anon_client: APIClient, user: OsmUser
) -> None:
    _prediction(user)
    public = _prediction(user, visibility=Visibility.PUBLIC)

    points = anon_client.get("/api/v1/predictions/centroid/").json()["features"]

    assert points == [
        {
            "type": "Feature",
            "geometry": {"type": "Point", "coordinates": [1.0, 1.0]},
            "properties": {"id": public.id, "title": "Banepa buildings", "category": None},
        }
    ]


def test_hashtags_are_counted_over_the_visible_predictions(
    anon_client: APIClient, user: OsmUser
) -> None:
    _prediction(user, description="#hidden")
    _prediction(user, description="Roofs #Nepal #flood", visibility=Visibility.PUBLIC)
    _prediction(user, description="Roads #nepal", visibility=Visibility.PUBLIC)

    assert anon_client.get("/api/v1/predictions/hashtags/").json() == [
        {"tag": "#nepal", "count": 2},
        {"tag": "#flood", "count": 1},
    ]


def test_a_map_point_without_a_description_has_a_title_without_its_number(
    anon_client: APIClient, user: OsmUser
) -> None:
    _prediction(user, description="", visibility=Visibility.PUBLIC)

    [point] = anon_client.get("/api/v1/predictions/centroid/").json()["features"]

    assert point["properties"]["title"] == "Map request"


@patch("predictions.views.get_cached_item")
def test_the_qgis_file_holds_the_features_over_the_imagery(
    mock_item, anon_client: APIClient, user: OsmUser, settings
) -> None:
    mock_item.return_value = {"properties": {"title": "A & B", "keywords": ["tree", "point"]}}
    prediction = _prediction(user, visibility=Visibility.PUBLIC)

    response = anon_client.get(_url(prediction, "layers.qlr"))
    text = response.content.decode()

    assert response["Content-Disposition"] == f'attachment; filename="{prediction.stac_id}.qlr"'
    assert f"/vsicurl/{settings.API_BASE_URL}/predictions/{prediction.id}/result.geojson" in text
    assert "url=https://tiles.example/{z}/{x}/{y}.png" in text
    assert 'name="A &amp; B"' in text
    assert "SimpleMarker" in text


@patch("predictions.deletion.remove_dir")
def test_deleting_a_published_prediction_removes_its_stac_item(
    mock_remove, user: OsmUser, stac: MagicMock
) -> None:
    from predictions.deletion import delete_prediction

    public, private = _prediction(user, visibility=Visibility.PUBLIC), _prediction(user)
    stac_id = public.stac_id

    delete_prediction(public)
    delete_prediction(private)

    stac.delete_item.assert_called_once_with("predictions", stac_id)

from unittest.mock import MagicMock, patch

import httpx
import pystac
import pytest
from django.test import Client
from rest_framework.test import APIClient

from accounts.models import OsmUser
from datasets.models import Dataset
from predictions.models import Prediction
from shared.enums import Visibility
from shared.exceptions import ValidationException
from shared.imagery_license import ImageryCatalogUnavailableError, require_imagery_license

CATALOG = "https://api.imagery.hotosm.org"
CUSTOM = "https://tiles.example/{z}/{x}/{y}"
ITEM = f"{CATALOG}/raster/collections/openaerialmap/items/62d8/tiles/W/{{z}}/{{x}}/{{y}}"
MAXAR = f"{CATALOG}/raster/collections/maxar-opendata/items/77ab/tiles/W/{{z}}/{{x}}/{{y}}"
MOSAIC = f"{CATALOG}/raster/searches/4cb6/tiles/W/{{z}}/{{x}}/{{y}}"
FILE_ID = "62d85d11d8499800053796c2"
FILE = f"https://tiles.openaerialmap.org/62d85d11d8499800053796c1/0/{FILE_ID}/{{z}}/{{x}}/{{y}}"


def _image(license_id: str | None, name: str = "a", collection: str = "openaerialmap") -> dict:
    return {
        "collection": collection,
        "properties": {"license": license_id} if license_id else {},
        "assets": {"visual": {"href": f"https://s3.example/{name}.tif"}},
    }


def _item(url: str) -> pystac.Item:
    item = pystac.Item(
        "survey",
        {"type": "Point", "coordinates": [1, 1]},
        [0, 0, 2, 2],
        pystac.utils.str_to_datetime("2026-01-01T00:00:00Z"),
        {},
    )
    item.add_link(pystac.Link(rel="source", target=url))
    return item


@pytest.fixture
def catalog(monkeypatch: pytest.MonkeyPatch) -> dict:
    answers: dict = {}

    def answer(method: str, url: str, **_) -> httpx.Response:
        found = answers[url.removeprefix(CATALOG)]
        request = httpx.Request(method, url)
        if isinstance(found, int):
            return httpx.Response(found, request=request)
        return httpx.Response(200, json=found, request=request)

    monkeypatch.setattr(httpx, "get", lambda url, **kwargs: answer("GET", url, **kwargs))
    monkeypatch.setattr(httpx, "post", lambda url, **kwargs: answer("POST", url, **kwargs))
    return answers


MAXAR_PATH = "/stac/collections/maxar-opendata/items/77ab"
ITEM_PATH = "/stac/collections/openaerialmap/items/62d8"
MOSAIC_PATH = "/raster/searches/4cb6/info"
TWO_IDS = {"search": {"search": {"ids": ["a", "b"]}}}


@pytest.mark.parametrize(
    ("url", "answers", "known"),
    [
        (ITEM, {ITEM_PATH: _image("CC-BY-4.0")}, True),
        (ITEM, {ITEM_PATH: _image(None)}, False),
        (ITEM, {ITEM_PATH: 404}, False),
        (
            MOSAIC,
            {MOSAIC_PATH: TWO_IDS, "/stac/search": {"features": [_image("CC-BY-4.0")] * 2}},
            True,
        ),
        (
            MOSAIC,
            {MOSAIC_PATH: TWO_IDS, "/stac/search": {"features": [_image("CC-BY-4.0")]}},
            False,
        ),
        (MOSAIC, {MOSAIC_PATH: 404}, False),
        (
            MOSAIC,
            {
                MOSAIC_PATH: TWO_IDS,
                "/stac/search": {"features": [_image(None, collection="maxar-opendata")] * 2},
                "/stac/collections/maxar-opendata": {"license": "CC-BY-NC-4.0"},
            },
            True,
        ),
        (
            MOSAIC,
            {
                MOSAIC_PATH: TWO_IDS,
                "/stac/search": {
                    "features": [_image(None, collection="maxar-opendata"), _image(None)]
                },
                "/stac/collections/maxar-opendata": {"license": "CC-BY-NC-4.0"},
            },
            False,
        ),
        (FILE, {"/stac/search": {"features": [_image("CC-BY-4.0", FILE_ID)]}}, True),
        (FILE, {"/stac/search": {"features": [_image("CC-BY-4.0", "other")]}}, False),
        (
            MAXAR,
            {
                MAXAR_PATH: _image(None, collection="maxar-opendata"),
                "/stac/collections/maxar-opendata": {"license": "CC-BY-NC-4.0"},
            },
            True,
        ),
        (CUSTOM, {}, False),
    ],
)
def test_only_a_license_for_every_image_makes_the_imagery_known(catalog, url, answers, known):
    catalog.update(answers)
    item = _item(url)

    if known:
        assert require_imagery_license(item, "source", {"image": url}, None) is False
        return
    with pytest.raises(ValidationException, match="imagery_license"):
        require_imagery_license(item, "source", {"image": url}, None)
    assert require_imagery_license(item, "source", {"image": url}, "CC-BY-4.0") is True
    assert item.get_single_link("source").extra_fields["license"] == "CC-BY-4.0"
    assert require_imagery_license(item, "source", {"image": url}, None) is False


def test_a_catalog_that_does_not_answer_stops_publishing_even_with_a_stated_license(catalog):
    catalog[ITEM_PATH] = 502

    with pytest.raises(ImageryCatalogUnavailableError):
        require_imagery_license(_item(ITEM), "source", {"image": ITEM}, "CC-BY-4.0")


def test_only_the_input_without_a_known_license_gets_the_stated_one(catalog):
    catalog[ITEM_PATH] = _image("CC-BY-NC-4.0")
    item = _item(ITEM)

    require_imagery_license(item, "source", {"post": ITEM, "pre": CUSTOM}, "CC0-1.0")

    licenses = {link.target: link.extra_fields.get("license") for link in item.get_links("source")}
    assert licenses == {ITEM: None, CUSTOM: "CC0-1.0"}


def test_a_stated_license_can_be_corrected(catalog):
    item = _item(CUSTOM)

    for stated in ("CC-BY-4.0", "CC-BY-NC-4.0"):
        require_imagery_license(item, "source", {"image": CUSTOM}, stated)

    assert item.get_single_link("source").extra_fields["license"] == "CC-BY-NC-4.0"


@pytest.fixture
def dataset(user: OsmUser) -> Dataset:
    return Dataset.objects.create(
        stac_id="survey-1",
        title="Survey",
        imagery={"image": CUSTOM},
        primary_input="image",
        status=Dataset.Status.BUILT,
        user=user,
    )


@pytest.fixture
def stac(monkeypatch: pytest.MonkeyPatch) -> MagicMock:
    backend = MagicMock()
    backend.get_item.return_value = _item(CUSTOM)
    monkeypatch.setattr("shared.integrations.stac._backend", lambda: backend)
    return backend


def test_a_dataset_goes_public_only_with_a_known_imagery_license(
    client: APIClient, dataset: Dataset, stac: MagicMock
) -> None:
    url = f"/api/v1/datasets/{dataset.id}/publish/"

    refused = client.post(url)
    dataset.refresh_from_db()
    assert (refused.status_code, dataset.visibility) == (400, Visibility.PRIVATE)
    assert "imagery_license" in refused.json()["error"]["message"]
    stac.publish_item.assert_not_called()

    accepted = client.post(url, {"imagery_license": "CC-BY-4.0"}, format="json")
    dataset.refresh_from_db()
    assert (accepted.status_code, dataset.visibility) == (200, Visibility.PUBLIC)
    published = stac.publish_item.call_args.args[1]
    assert published.get_single_link("source").extra_fields["license"] == "CC-BY-4.0"


def test_a_dataset_that_is_not_built_cannot_go_public(
    client: APIClient, dataset: Dataset, stac: MagicMock
) -> None:
    Dataset.objects.filter(pk=dataset.pk).update(status=Dataset.Status.BUILDING)

    response = client.post(f"/api/v1/datasets/{dataset.id}/publish/")

    assert response.status_code == 409


@pytest.mark.usefixtures("write_result")
def test_a_prediction_goes_public_only_with_a_known_imagery_license(
    client: APIClient, user: OsmUser, stac: MagicMock
) -> None:
    prediction = Prediction.objects.create(
        local_model_stac_id="model-1",
        imagery={"image": CUSTOM},
        primary_input="image",
        geometry={"type": "Polygon", "coordinates": [[[0, 0], [2, 0], [2, 2], [0, 0]]]},
        zoom=19,
        status="completed",
        results_ready=True,
        user=user,
    )
    stac.item_exists.return_value = False
    url = f"/api/v1/predictions/{prediction.id}/publish/"

    refused = client.post(url)
    prediction.refresh_from_db()
    assert (refused.status_code, prediction.visibility) == (400, Visibility.PRIVATE)
    stac.publish_item.assert_not_called()

    accepted = client.post(url, {"imagery_license": "CC-BY-SA-4.0"}, format="json")
    prediction.refresh_from_db()
    assert (accepted.status_code, prediction.visibility) == (200, Visibility.PUBLIC)
    published = stac.publish_item.call_args.args[1]
    assert published.get_single_link("xyz").extra_fields["license"] == "CC-BY-SA-4.0"


def test_django_admin_cannot_make_a_dataset_public(dataset: Dataset, admin_site: Client) -> None:
    url = f"/django-admin/datasets/dataset/{dataset.id}/change/"

    response = admin_site.post(
        url, {"status": "built", "user": dataset.user_id, "error": "", "visibility": "public"}
    )

    assert response.status_code == 302
    dataset.refresh_from_db()
    assert dataset.visibility == Visibility.PRIVATE


@patch("datasets.views.publish_dataset_to_hf")
def test_hugging_face_needs_a_known_imagery_license_too(
    mock_task, admin_client: APIClient, dataset: Dataset, stac: MagicMock, settings
) -> None:
    settings.HF_DATASET_ORG, settings.HF_TOKEN = "hot-datasets", "hf-test-token"
    url = f"/api/v1/datasets/{dataset.id}/publish-hf/"

    assert admin_client.post(url).status_code == 400
    mock_task.enqueue.assert_not_called()

    body = {"imagery_license": "CC-BY-4.0"}
    assert admin_client.post(url, body, format="json").status_code == 202
    mock_task.enqueue.assert_called_once_with(dataset_id=dataset.id)

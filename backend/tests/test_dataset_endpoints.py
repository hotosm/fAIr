
from unittest.mock import patch

import pytest
from django.contrib.gis.geos import Polygon

from datasets.models import AOI, Dataset
from accounts.models import OsmUser


@pytest.fixture
def aoi(db, user: OsmUser) -> AOI:
    placeholder = Dataset.objects.create(
        stac_id="placeholder",
        title="placeholder",
        imagery={"image": "https://tiles.example/{z}/{x}/{y}.png"},
        primary_input="image",
        user=user,
    )
    polygon = Polygon(((0, 0), (0, 1), (1, 1), (1, 0), (0, 0)), srid=4326)
    return AOI.objects.create(dataset=placeholder, geom=polygon, user=user)


def test_dataset_build_validates_tms_url(client, aoi):
    response = client.post(
        "/api/v1/datasets/build/",
        data={
            "title": "My dataset",
            "description": "demo",
            "source_imagery": "https://tiles.example/static.png",
            "aoi_ids": [aoi.id],
            "label_tasks": ["semantic-segmentation"],
            "osm_tags": {"building": ["*"]},
            "keywords": ["buildings"],
        },
        format="json",
    )
    assert response.status_code == 400
    assert "source_imagery" in response.json()["error"]["details"]


def test_dataset_build_rejects_unknown_aoi(client):
    response = client.post(
        "/api/v1/datasets/build/",
        data={
            "title": "My dataset",
            "description": "demo",
            "source_imagery": "https://tiles.example/{z}/{x}/{y}.png",
            "category": "buildings",
            "zoom": 19,
            "aoi_ids": [99999],
            "label_tasks": ["semantic-segmentation"],
            "osm_tags": {"building": ["yes"]},
            "keywords": ["buildings"],
            "geometry_types": ["polygon"],
        },
        format="json",
    )
    assert response.status_code == 404


@pytest.mark.parametrize(("zoom", "expected_status"), [(24, 202), (25, 400)])
@patch("datasets.views.build_dataset")
def test_dataset_build_accepts_zoom_up_to_24(
    mock_task, client, aoi, zoom: int, expected_status: int
):
    response = client.post(
        "/api/v1/datasets/build/",
        data={
            "title": "My dataset",
            "description": "demo",
            "source_imagery": "https://tiles.example/{z}/{x}/{y}.png",
            "category": "buildings",
            "zoom": zoom,
            "aoi_ids": [aoi.id],
            "label_tasks": ["semantic-segmentation"],
            "osm_tags": {"building": ["yes"]},
            "keywords": ["buildings"],
            "geometry_types": ["polygon"],
        },
        format="json",
    )
    assert response.status_code == expected_status, response.content


def test_dataset_build_requires_category(client, aoi):
    response = client.post(
        "/api/v1/datasets/build/",
        data={
            "title": "My dataset",
            "description": "demo",
            "source_imagery": "https://tiles.example/{z}/{x}/{y}.png",
            "zoom": 19,
            "aoi_ids": [aoi.id],
            "label_tasks": ["semantic-segmentation"],
            "osm_tags": {"building": ["yes"]},
            "keywords": ["buildings"],
            "geometry_types": ["polygon"],
        },
        format="json",
    )
    assert response.status_code == 400
    assert "category" in response.json()["error"]["details"]


def test_generic_dataset_create_is_not_offered(client):
    response = client.post("/api/v1/datasets/", data={"title": "Direct"}, format="json")
    assert response.status_code == 405


def test_expand_stac_fetches_only_built_datasets(client, user):
    imagery = {"image": "https://tiles.example/{z}/{x}/{y}.png"}
    for stac_id, dataset_status in [
        ("built-one", Dataset.Status.BUILT),
        ("failed-one", Dataset.Status.FAILED),
        ("building-one", Dataset.Status.BUILDING),
    ]:
        Dataset.objects.create(
            stac_id=stac_id,
            title=stac_id,
            imagery=imagery,
            primary_input="image",
            status=dataset_status,
            user=user,
        )
    item = {"id": "built-one", "properties": {"title": "built-one"}}

    with patch(
        "shared.stac_expand.bulk_get_cached_items",
        return_value={("datasets", "built-one"): item},
    ) as fetch:
        response = client.get("/api/v1/datasets/?expand=stac")

    assert response.status_code == 200
    stac_by_id = {row["stac_id"]: row["stac"] for row in response.json()["results"]}
    assert stac_by_id["failed-one"] is None
    assert stac_by_id["building-one"] is None
    fetch.assert_called_once_with([("datasets", "built-one")])

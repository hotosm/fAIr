import json
import zipfile
from pathlib import Path
from unittest.mock import MagicMock, patch

import mercantile
import pytest
from django.contrib.gis.geos import Polygon
from fair.osm import OSMFetchError
from fair.utils.data import create_dataset_archive
from shapely.geometry import box, mapping, shape

from accounts.models import OsmUser
from datasets.models import AOI, Dataset
from datasets.tasks import _materialize_dataset_assets

# Two diagonal zoom-19 tiles: the dataset AOI is the 2 by 2 tiles around them.
_TILES = [
    mercantile.Tile(380 * 1024 + 500, 215 * 1024 + 300, 19),
    mercantile.Tile(380 * 1024 + 501, 215 * 1024 + 301, 19),
]
_ON_CHIP, _OTHER_CHIP = (mercantile.bounds(tile) for tile in _TILES)
_TILE_SIZE = _ON_CHIP.east - _ON_CHIP.west


def _chip(directory: Path, tile: mercantile.Tile) -> Path:
    import numpy as np
    import rasterio
    from rasterio.transform import from_bounds

    path = directory / f"OAM-{tile.x}-{tile.y}-{tile.z}.tif"
    profile = {"driver": "GTiff", "width": 4, "height": 4, "count": 3, "dtype": "uint8"}
    profile |= {"crs": "EPSG:4326", "transform": from_bounds(*mercantile.bounds(tile), 4, 4)}
    with rasterio.open(path, "w", **profile) as chip:
        chip.write(np.zeros((3, 4, 4), dtype="uint8"))
    return path


def _feature(west: float, south: float, east: float, north: float, properties: dict) -> dict:
    geometry = json.loads(json.dumps(mapping(box(west, south, east, north))))
    return {"type": "Feature", "geometry": geometry, "properties": properties}


def _building(osm_id: int) -> dict:
    return {"osm_id": osm_id, "osm_type": "ways_poly", "tags": {"building": "yes"}}


def _features() -> list[dict]:
    inset = _TILE_SIZE / 4
    return [
        # Inside the first chip.
        _feature(
            _ON_CHIP.west + inset,
            _ON_CHIP.south + inset,
            _ON_CHIP.east - inset,
            _ON_CHIP.north - inset,
            _building(1),
        ),
        # Crosses the first chip's west edge, so half of it lies outside every chip.
        _feature(
            _ON_CHIP.west - inset,
            _ON_CHIP.south + inset,
            _ON_CHIP.west + inset,
            _ON_CHIP.north - inset,
            _building(2),
        ),
        # On the tile east of the first chip.
        _feature(
            _ON_CHIP.east + inset,
            _ON_CHIP.south + inset,
            _OTHER_CHIP.east - inset,
            _ON_CHIP.north - inset,
            _building(3),
        ),
    ]


@pytest.fixture
def dataset(user: OsmUser) -> Dataset:
    built = Dataset.objects.create(
        stac_id="osm-labels",
        title="OSM labels",
        imagery={"image": "https://t.example/{z}/{x}/{y}"},
        primary_input="image",
        status=Dataset.Status.BUILDING,
        user=user,
    )
    west, south = _ON_CHIP.west, _OTHER_CHIP.south
    east, north = _OTHER_CHIP.east, _ON_CHIP.north
    AOI.objects.create(
        geom=Polygon(
            ((west, south), (west, north), (east, north), (east, south), (west, south)), srid=4326
        ),
        user=user,
        dataset=built,
    )
    return built


def _materialize(dataset: Dataset, tmp_path: Path, **sources) -> list[dict]:
    chips, stored = tmp_path / "chips", tmp_path / "stored"
    chips.mkdir()
    stored.mkdir()

    def download(_tms, _zoom, _tile_size, tiles, _local_dir):
        return {path.name: path for path in (_chip(chips, tile) for tile in tiles)}, set()

    with (
        patch("datasets.tasks._download_chips", side_effect=download),
        patch("datasets.tasks.upload_chips"),
        patch("datasets.tasks.write_bundle", return_value={}),
        patch("datasets.tasks.UPath", return_value=stored),
    ):
        _materialize_dataset_assets(
            dataset,
            zoom=19,
            geometry_types=["polygon"],
            osm_tags=sources.get("osm_tags"),
            osm_source=sources.get("osm_source", "raw-data"),
            labels_url=sources.get("labels_url"),
            labels_file_uri=None,
            class_property=sources.get("class_property", "class"),
            bundle_dir=Path("unused"),
            imagery_quality="high",
            tile_size=None,
        )
    return json.loads((stored / "labels.geojson").read_text())["features"]


def _serves(features: list[dict]):
    def fetch(engine, tags, geometry_types, bbox, target, **kwargs):
        target.write_text(json.dumps({"type": "FeatureCollection", "features": features}))
        return target

    return fetch


@pytest.mark.parametrize("engine", ["raw-data", "postpass"])
def test_osm_labels_come_from_one_query_and_keep_the_features_on_a_chip_whole(
    dataset, tmp_path, engine
):
    outside = _feature(
        _OTHER_CHIP.east + _TILE_SIZE,
        _OTHER_CHIP.south,
        _OTHER_CHIP.east + 2 * _TILE_SIZE,
        _OTHER_CHIP.north,
        _building(4),
    )
    with patch("datasets.tasks.fetch_osm", side_effect=_serves([*_features(), outside])) as fetch:
        labels = _materialize(dataset, tmp_path, osm_tags={"building": ["*"]}, osm_source=engine)

    fetch.assert_called_once()
    queried_engine, _, _, area, _ = fetch.call_args.args
    assert queried_engine == engine
    chips = box(_ON_CHIP.west, _OTHER_CHIP.south, _OTHER_CHIP.east, _ON_CHIP.north)
    assert shape(area).symmetric_difference(chips).area < 1e-15
    assert [f["properties"]["tags"] for f in labels] == [{"building": "yes"}] * 3
    assert [f["geometry"] for f in labels] == [f["geometry"] for f in _features()]


def test_the_archive_holds_the_area_and_training_finds_only_the_labels(dataset, tmp_path):
    with patch("datasets.tasks.fetch_osm", side_effect=_serves(_features())):
        _materialize(dataset, tmp_path, osm_tags={"building": ["*"]})

    labels = tmp_path / "stored"
    assert [path.name for path in labels.glob("*.geojson")] == ["labels.geojson"]
    archive = create_dataset_archive(
        {"image": str(tmp_path / "chips")}, str(labels), str(tmp_path / "dataset.zip")
    )
    with zipfile.ZipFile(archive) as files:
        area = shape(json.loads(files.read("labels/aoi.json")))
    assert area.equals(shape(json.loads(dataset.aois.get().geom.geojson)))


@patch("datasets.tasks.download_labels")
def test_url_labels_keep_only_the_features_on_a_chip(mock_download, dataset, tmp_path):
    outside = _feature(
        _OTHER_CHIP.east + _TILE_SIZE,
        _OTHER_CHIP.south,
        _OTHER_CHIP.east + 2 * _TILE_SIZE,
        _OTHER_CHIP.north,
        {},
    )
    features = [{**f, "properties": {"class": "building"}} for f in [*_features(), outside]]

    def write(url, target):
        target.write_text(json.dumps({"type": "FeatureCollection", "features": features}))

    mock_download.side_effect = write

    labels = _materialize(dataset, tmp_path, labels_url="https://labels.example/l.geojson")

    assert [f["geometry"] for f in labels] == [f["geometry"] for f in features[:3]]


def test_an_osm_engine_error_fails_the_build_without_its_text(dataset, tmp_path):
    error = OSMFetchError("Postpass query: HTTP 400 pq: column secret does not exist")
    with (
        patch("datasets.tasks.fetch_osm", side_effect=error),
        pytest.raises(
            RuntimeError, match="^Fetching the OSM labels from postpass failed$"
        ) as raised,
    ):
        _materialize(dataset, tmp_path, osm_tags={"building": ["*"]}, osm_source="postpass")

    assert raised.value.__cause__ is error


def _payload(aoi: AOI, **changes) -> dict:
    return {
        "title": "Banepa buildings",
        "description": "buildings",
        "source_imagery": "https://tiles.example/{z}/{x}/{y}.png",
        "category": "buildings",
        "zoom": 19,
        "aoi_ids": [aoi.id],
        "label_tasks": ["semantic-segmentation"],
        "osm_tags": {"building": ["*"]},
        "keywords": ["building"],
        "geometry_types": ["polygon"],
        **changes,
    }


@pytest.fixture
def aoi(user: OsmUser) -> AOI:
    return AOI.objects.create(
        geom=Polygon(((85.5, 27.6), (85.5, 27.61), (85.51, 27.61), (85.5, 27.6)), srid=4326),
        user=user,
    )


@pytest.mark.parametrize(
    ("sent", "queued"), [({}, "raw-data"), ({"osm_source": "postpass"}, "postpass")]
)
@patch("datasets.views.build_dataset")
def test_build_queues_the_osm_source(mock_task, client, aoi, sent, queued):
    response = client.post("/api/v1/datasets/build/", data=_payload(aoi, **sent), format="json")

    assert response.status_code == 202, response.json()
    assert mock_task.enqueue.call_args.kwargs["osm_source"] == queued


@pytest.mark.parametrize(
    "changes",
    [
        {"osm_source": "overpass"},
        {
            "osm_source": "postpass",
            "osm_tags": None,
            "labels_url": "https://labels.example/l.geojson",
        },
    ],
    ids=["unknown-engine", "without-osm-tags"],
)
@patch("datasets.views.build_dataset", MagicMock())
def test_build_rejects_an_unusable_osm_source(client, aoi, changes):
    payload = {key: value for key, value in _payload(aoi, **changes).items() if value is not None}

    response = client.post("/api/v1/datasets/build/", data=payload, format="json")

    assert response.status_code == 400
    assert "osm_source" in response.json()["error"]["details"]

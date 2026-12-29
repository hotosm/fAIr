import json
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from unittest.mock import patch

import mercantile
import numpy as np
import pytest
import rasterio
from django.contrib.gis.geos import Polygon
from rasterio.transform import from_bounds
from shapely import unary_union
from shapely.geometry import LineString, MultiPolygon, Point, box, mapping, shape

from accounts.models import OsmUser
from datasets.models import AOI, Dataset
from datasets.tasks import _download_chips, _materialize_dataset_assets, _outside_imagery
from datasets.tile_selection import area_tiles, chip_name, footprints, select_tiles, tiles_inside

Z = 19
# The middle of a 5 by 5 block of tiles.
MIDDLE = mercantile.Tile(380 * 1024 + 502, 215 * 1024 + 302, Z)
BLOCK = {
    mercantile.Tile(MIDDLE.x + dx, MIDDLE.y + dy, Z) for dx in range(-2, 3) for dy in range(-2, 3)
}


def _label_inside(tile: mercantile.Tile) -> dict:
    west, south, east, north = mercantile.bounds(tile)
    inset = (east - west) / 4
    geometry = mapping(box(west + inset, south + inset, east - inset, north - inset))
    properties = {"osm_id": 1, "osm_type": "ways_poly", "tags": {"building": "yes"}}
    return {
        "type": "Feature",
        "properties": properties,
        "geometry": json.loads(json.dumps(geometry)),
    }


def _block_area():
    west, _, _, north = mercantile.bounds(MIDDLE.x - 2, MIDDLE.y - 2, Z)
    _, south, east, _ = mercantile.bounds(MIDDLE.x + 2, MIDDLE.y + 2, Z)
    return box(west, south, east, north)


def test_the_area_tiles_leave_out_tiles_that_only_share_its_edge():
    corner = {t for t in BLOCK if t.x > MIDDLE.x and t.y < MIDDLE.y}
    area = _block_area().difference(unary_union([box(*mercantile.bounds(t)) for t in corner]))

    assert area_tiles(area, Z) == BLOCK - corner


def test_the_tiles_inside_an_area_leave_out_those_its_edge_crosses():
    hole = box(*mercantile.bounds(MIDDLE)).buffer(-1e-5)
    area = _area_cutting_the_west_tiles().difference(hole)

    west_column = {t for t in BLOCK if t.x == MIDDLE.x - 2}
    assert tiles_inside(area_tiles(area, Z), area) == BLOCK - west_column - {MIDDLE}


@pytest.mark.parametrize("decimals", [6, 7, 15])
def test_an_area_drawn_along_tile_edges_keeps_its_tiles_when_rounded(decimals):
    first = mercantile.tile(114.7742, 7.9042, Z)
    for shift in range(20):
        x, y = first.x + shift, first.y + shift
        tiles = {mercantile.Tile(x + dx, y + dy, Z) for dx in range(3) for dy in range(3)}
        west, _, _, north = mercantile.bounds(x, y, Z)
        _, south, east, _ = mercantile.bounds(x + 2, y + 2, Z)
        area = box(*(round(side, decimals) for side in (west, south, east, north)))

        assert tiles_inside(area_tiles(area, Z), area) == tiles


@pytest.mark.parametrize(("rings", "count"), [(0, 1), (1, 9), (2, 25)])
def test_a_label_brings_its_tile_and_the_rings_around_it(rings, count):
    labelled, ring, negatives = select_tiles(BLOCK, [_label_inside(MIDDLE)], rings, 0, "seed")

    assert labelled == {MIDDLE}
    assert len(ring) == count - 1
    assert negatives == set()


def test_rings_stop_at_the_area():
    corner = mercantile.Tile(MIDDLE.x - 2, MIDDLE.y - 2, Z)

    labelled, ring, _ = select_tiles(BLOCK, [_label_inside(corner)], 1, 0, "seed")

    assert len(labelled | ring) == 4
    assert ring <= BLOCK


@pytest.mark.parametrize(
    "geometry",
    [
        Point(mercantile.bounds(MIDDLE).west, mercantile.bounds(MIDDLE).north),
        LineString([(mercantile.bounds(MIDDLE).west, 0), (mercantile.bounds(MIDDLE).west, 90)]),
    ],
    ids=["corner-point", "line-on-an-edge"],
)
def test_a_label_on_a_tile_edge_brings_every_tile_it_touches(geometry):
    label = {"type": "Feature", "properties": {}, "geometry": mapping(geometry)}

    labelled, _, _ = select_tiles(BLOCK, [label], 0, 0, "seed")

    assert MIDDLE in labelled
    assert mercantile.Tile(MIDDLE.x - 1, MIDDLE.y, Z) in labelled


def test_an_empty_label_selects_nothing():
    label = {
        "type": "Feature",
        "properties": {},
        "geometry": {"type": "Polygon", "coordinates": []},
    }

    assert select_tiles(BLOCK, [label], 1, 0, "seed") == (set(), set(), set())


def test_every_tile_is_downloaded_at_100_percent():
    labelled, ring, negatives = select_tiles(BLOCK, [_label_inside(MIDDLE)], 1, 100, "seed")

    assert labelled | ring | negatives == BLOCK
    assert len(labelled) + len(ring) + len(negatives) == len(BLOCK)


def test_the_sample_stops_at_the_tiles_left():
    four_more = {t for t in BLOCK if t.x == MIDDLE.x + 2 and t.y != MIDDLE.y}
    area = {t for t in BLOCK if abs(t.x - MIDDLE.x) <= 1 and abs(t.y - MIDDLE.y) <= 1} | four_more

    _, _, negatives = select_tiles(area, [_label_inside(MIDDLE)], 1, 99, "seed")

    assert negatives == four_more


def test_an_area_without_tiles_beyond_the_rings_samples_nothing():
    corner = {t for t in BLOCK if t.x > MIDDLE.x and t.y < MIDDLE.y}

    assert select_tiles(BLOCK - corner, [_label_inside(MIDDLE)], 2, 99, "seed")[2] == set()


def test_rings_at_the_edge_of_the_world_stay_in_range():
    corner = mercantile.Tile(0, 0, Z)
    area = {corner, mercantile.Tile(1, 0, Z), mercantile.Tile(0, 1, Z)}

    centre = box(*mercantile.bounds(corner)).centroid
    label = {"type": "Feature", "properties": {}, "geometry": centre.__geo_interface__}

    labelled, ring, _ = select_tiles(area, [label], 1, 0, "seed")

    assert (labelled, ring) == ({corner}, area - {corner})


def test_any_percent_above_zero_samples_at_least_one_tile():
    assert len(select_tiles(BLOCK, [_label_inside(MIDDLE)], 0, 10, "seed")[2]) == 1


def test_the_negative_sample_is_its_share_of_the_rest_and_the_same_for_one_seed():
    first = select_tiles(BLOCK, [_label_inside(MIDDLE)], 1, 44, "dataset-a")
    again = select_tiles(BLOCK, [_label_inside(MIDDLE)], 1, 44, "dataset-a")
    other = select_tiles(BLOCK, [_label_inside(MIDDLE)], 1, 44, "dataset-b")

    # 44 percent of the 9 label and ring tiles.
    assert len(first[2]) == 4
    assert first == again
    assert first[2] != other[2]


def _tif(
    directory: Path, tile: mercantile.Tile, data=None, nodata=None, colormap=None, **options
) -> None:
    data = np.full((3, 4, 4), 120, dtype="uint8") if data is None else data
    count, height, width = data.shape
    profile = {
        "driver": "GTiff",
        "width": width,
        "height": height,
        "count": count,
        "dtype": "uint8",
    }
    profile |= {
        "crs": "EPSG:4326",
        "transform": from_bounds(*mercantile.bounds(tile), width, height),
    }
    path = directory / f"OAM-{tile.x}-{tile.y}-{tile.z}.tif"
    with rasterio.open(path, "w", nodata=nodata, **profile, **options) as chip:
        chip.write(data)
        if colormap:
            chip.write_colormap(1, colormap)


def _chip_files(tiles) -> dict[str, Path]:
    return {f"OAM-{t.x}-{t.y}-{t.z}.tif": Path(f"OAM-{t.x}-{t.y}-{t.z}.tif") for t in tiles}


@pytest.fixture
def dataset(user: OsmUser) -> Dataset:
    built = Dataset.objects.create(
        stac_id="tile-selection",
        title="Tile selection",
        imagery={"image": "https://t.example/{z}/{x}/{y}"},
        primary_input="image",
        status=Dataset.Status.BUILDING,
        user=user,
    )
    AOI.objects.create(geom=Polygon.from_bbox(_block_area().bounds), user=user, dataset=built)
    return built


def _bounds_of(chip_id: str):
    _, x, y, z = chip_id.split("-")
    return tuple(mercantile.bounds(int(x), int(y), int(z)))


def _materialize(
    dataset: Dataset,
    download,
    labels=None,
    outside=frozenset(),
    blank=frozenset(),
    sleep=lambda _s: None,
    **options,
):
    with (
        patch("datasets.tasks._fetch_osm_features", return_value=labels or [_label_inside(MIDDLE)]),
        patch("datasets.tasks._outside_imagery", return_value={chip_name(t) for t in outside}),
        patch(
            "datasets.tasks._download_chips",
            side_effect=lambda *args: (download(*args), {chip_name(t) for t in blank}),
        ),
        patch("datasets.tasks.time.sleep", sleep),
        patch("datasets.tasks.upload_chips"),
        patch(
            "datasets.tasks.chip_bounds",
            side_effect=lambda chips: {c: _bounds_of(c) for c in chips},
        ),
        patch("datasets.tasks.write_bundle", return_value={}) as write,
        patch("datasets.tasks.UPath"),
    ):
        materialized, _ = _materialize_dataset_assets(
            dataset,
            zoom=Z,
            geometry_types=["polygon"],
            osm_tags={"building": ["*"]},
            labels_url=None,
            labels_file_uri=None,
            class_property="class",
            bundle_dir=Path("unused"),
            imagery_quality="high",
            tile_size=None,
            neighbour_rings=1,
            negative_sample_percent=44,
            **options,
        )
    return write, materialized


def _area_cutting_the_west_tiles():
    west, south, east, north = _block_area().bounds
    return box(west + (east - west) / 10, south, east, north)


@pytest.mark.django_db
def test_a_build_without_edge_tiles_keeps_the_area_and_drops_their_labels(dataset):
    cut = _area_cutting_the_west_tiles()
    dataset.aois.update(geom=Polygon.from_bbox(cut.bounds))
    west_tile = mercantile.Tile(MIDDLE.x - 2, MIDDLE.y, Z)
    labels = [_label_inside(MIDDLE), _label_inside(west_tile)]
    requested: list[set] = []

    def download(_tms, _zoom, _tile_size, tiles, _local_dir):
        requested.append(tiles)
        return _chip_files(tiles)

    _, whole = _materialize(dataset, download, labels, drop_edge_tiles=True)
    _, every = _materialize(dataset, download, labels)

    assert west_tile not in requested[0]
    assert {t.x for t in requested[0]} <= {MIDDLE.x + dx for dx in range(-1, 3)}
    assert west_tile in requested[1]
    assert (whole.label_count, every.label_count) == (1, 2)
    assert shape(whole.geometry).equals(cut)


@pytest.mark.django_db
def test_a_build_without_edge_tiles_fails_when_no_tile_is_left(dataset):
    west, south, east, north = mercantile.bounds(MIDDLE)
    inset = (east - west) / 10
    dataset.aois.update(geom=Polygon.from_bbox((west + inset, south, east, north)))

    with pytest.raises(ValueError, match="every zoom 19 tile crosses the edge of the AOIs"):
        _materialize(dataset, lambda *_: {}, drop_edge_tiles=True)


@pytest.mark.django_db
def test_a_build_downloads_the_label_tiles_and_a_sample_of_the_rest(dataset):
    requested: list[set] = []

    def download(_tms, _zoom, _tile_size, tiles, _local_dir):
        requested.append(tiles)
        return _chip_files(tiles)

    _, materialized = _materialize(dataset, download)

    (tiles,) = requested
    ring = {t for t in BLOCK if abs(t.x - MIDDLE.x) <= 1 and abs(t.y - MIDDLE.y) <= 1}
    assert ring <= tiles <= BLOCK
    assert len(tiles) == 9 + 4
    assert materialized.labels_outside_imagery == 0


@pytest.mark.django_db
def test_a_build_fails_when_a_tile_with_a_label_is_missing(dataset):
    def download(_tms, _zoom, _tile_size, tiles, _local_dir):
        return _chip_files(tiles - {MIDDLE})

    with pytest.raises(RuntimeError, match=r"1 tiles with labels failed to download"):
        _materialize(dataset, download)


@pytest.mark.django_db
def test_a_build_leaves_out_label_tiles_outside_the_imagery(dataset):
    east = mercantile.Tile(MIDDLE.x + 1, MIDDLE.y, Z)

    def download(_tms, _zoom, _tile_size, tiles, _local_dir):
        return _chip_files(tiles - {east})

    write, materialized = _materialize(
        dataset, download, [_label_inside(MIDDLE), _label_inside(east)], {east}
    )

    assert f"OAM-{east.x}-{east.y}-{Z}" not in write.call_args.args[0]["image"]
    assert [f["geometry"] for f in write.call_args.args[1]] == [_label_inside(MIDDLE)["geometry"]]
    assert materialized.labels_outside_imagery == 1


@pytest.mark.django_db
def test_a_label_on_a_dropped_and_a_kept_tile_stays(dataset):
    east = mercantile.Tile(MIDDLE.x + 1, MIDDLE.y, Z)
    across = _label_inside(MIDDLE) | {
        "geometry": mapping(
            box(*mercantile.bounds(MIDDLE)).union(box(*mercantile.bounds(east))).buffer(-1e-7)
        )
    }

    def download(_tms, _zoom, _tile_size, tiles, _local_dir):
        return _chip_files(tiles - {east})

    write, materialized = _materialize(dataset, download, [across, _label_inside(MIDDLE)], {east})

    assert len(write.call_args.args[1]) == 2
    assert materialized.labels_outside_imagery == 0


def _dataset_over(user: OsmUser, stac_id: str, areas) -> Dataset:
    built = Dataset.objects.create(
        stac_id=stac_id,
        title=stac_id,
        imagery={"image": "https://t.example/{z}/{x}/{y}"},
        primary_input="image",
        status=Dataset.Status.BUILDING,
        user=user,
    )
    for area in areas:
        AOI.objects.create(geom=Polygon.from_bbox(area), user=user, dataset=built)
    return built


@pytest.mark.django_db
def test_osm_features_between_two_areas_are_not_counted_as_left_out(user):
    far = mercantile.Tile(MIDDLE.x + 6, MIDDLE.y, Z)
    gap = mercantile.Tile(MIDDLE.x + 3, MIDDLE.y, Z)
    areas = [box(*mercantile.bounds(t)).buffer(-1e-7).bounds for t in (MIDDLE, far)]

    def download(_tms, _zoom, _tile_size, tiles, _local_dir):
        return _chip_files(tiles)

    write, materialized = _materialize(
        _dataset_over(user, "apart", areas), download, [_label_inside(MIDDLE), _label_inside(gap)]
    )

    assert [f["geometry"] for f in write.call_args.args[1]] == [_label_inside(MIDDLE)["geometry"]]
    assert materialized.labels_outside_imagery == 0


@pytest.mark.django_db
def test_a_build_leaves_out_blank_label_tiles_and_counts_their_labels(dataset):
    east = mercantile.Tile(MIDDLE.x + 1, MIDDLE.y, Z)

    def download(_tms, _zoom, _tile_size, tiles, _local_dir):
        return _chip_files(tiles - {east})

    write, materialized = _materialize(
        dataset, download, [_label_inside(MIDDLE), _label_inside(east)], blank={east}
    )

    assert f"OAM-{east.x}-{east.y}-{Z}" not in write.call_args.args[0]["image"]
    assert [f["geometry"] for f in write.call_args.args[1]] == [_label_inside(MIDDLE)["geometry"]]
    assert materialized.labels_outside_imagery == 1


@pytest.mark.django_db
def test_a_build_keeps_asking_for_blank_tiles_with_labels_only(dataset):
    west = mercantile.Tile(MIDDLE.x - 1, MIDDLE.y, Z)
    blank, calls, waits = {MIDDLE, west}, [], []

    def download(_tms, _zoom, _tile_size, tiles, _local_dir):
        calls.append(tiles)
        if len(calls) == 2:
            blank.remove(MIDDLE)
            return {}
        return _chip_files(tiles - blank)

    write, materialized = _materialize(dataset, download, blank=blank, sleep=waits.append)

    assert calls[0] >= {MIDDLE, west}
    assert calls[1:] == [{MIDDLE}, {MIDDLE}]
    assert waits == [30, 30]
    chips = write.call_args.args[0]["image"]
    assert f"OAM-{MIDDLE.x}-{MIDDLE.y}-{Z}" in chips
    assert f"OAM-{west.x}-{west.y}-{Z}" not in chips
    assert materialized.labels_outside_imagery == 0


@pytest.mark.django_db
def test_a_build_fails_when_every_label_tile_is_blank(dataset):
    def download(_tms, _zoom, _tile_size, tiles, _local_dir):
        return _chip_files(tiles - {MIDDLE})

    with pytest.raises(ValueError, match="no tile with labels has imagery in image"):
        _materialize(dataset, download, blank={MIDDLE})


@pytest.mark.django_db
def test_a_build_fails_when_every_label_tile_is_outside_the_imagery(dataset):
    def download(_tms, _zoom, _tile_size, tiles, _local_dir):
        return _chip_files(tiles - {MIDDLE})

    with pytest.raises(ValueError, match="no tile with labels has imagery in image"):
        _materialize(dataset, download, outside={MIDDLE})


@pytest.fixture
def tile_server():
    codes = {"1": 404, "2": 204, "3": 503, "4": 200}

    class Handler(BaseHTTPRequestHandler):
        def do_GET(self):
            self.send_response(codes[self.path.split("/")[2]])
            self.end_headers()

        def log_message(self, *args):
            pass

    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{server.server_port}/{{z}}/{{x}}/{{y}}"
    server.shutdown()
    server.server_close()


def test_only_204_and_404_mean_outside_the_imagery(tile_server):
    tiles = [mercantile.Tile(x, 7, Z) for x in (1, 2, 3, 4)]

    assert _outside_imagery(tile_server, None, tiles) == {chip_name(tiles[0]), chip_name(tiles[1])}


def test_a_tile_that_does_not_answer_is_not_outside_the_imagery():
    assert _outside_imagery("http://127.0.0.1:9/{z}/{x}/{y}", None, [MIDDLE]) == set()


@pytest.mark.django_db
def test_a_build_without_a_label_on_its_tiles_downloads_nothing(dataset):
    with (
        patch("datasets.tasks._fetch_osm_features", return_value=[]),
        patch("datasets.tasks._download_chips") as download,
        pytest.raises(ValueError, match="no label touches a tile of the AOIs"),
    ):
        _materialize_dataset_assets(
            dataset,
            zoom=Z,
            geometry_types=["polygon"],
            osm_tags={"building": ["*"]},
            labels_url=None,
            labels_file_uri=None,
            class_property="class",
            bundle_dir=Path("unused"),
            imagery_quality="high",
            tile_size=None,
        )

    download.assert_not_called()


@pytest.mark.django_db
def test_a_build_goes_on_when_only_tiles_without_labels_are_missing(dataset):
    def download(_tms, _zoom, _tile_size, tiles, _local_dir):
        return _chip_files(tiles & {MIDDLE})

    write, _ = _materialize(dataset, download)

    assert set(write.call_args.args[0]["image"]) == {f"OAM-{MIDDLE.x}-{MIDDLE.y}-{Z}"}


def test_a_failed_tile_is_requested_once_more(tmp_path):
    tiles = {MIDDLE, mercantile.Tile(MIDDLE.x + 1, MIDDLE.y, Z)}
    calls: list[int] = []

    async def download_tiles(*, geojson, out, **kwargs):
        calls.append(len(geojson["features"]))
        chips = Path(out) / "chips"
        chips.mkdir(exist_ok=True)
        # The first call loses the second tile.
        for tile in sorted(tiles)[: 1 if len(calls) == 1 else 2]:
            _tif(chips, tile)
        return str(chips)

    with patch("geomltoolkits.downloader.tms.download_tiles", download_tiles):
        files, _ = _download_chips("https://t.example/{z}/{x}/{y}", Z, None, tiles, tmp_path)

    assert calls == [2, 1]
    assert set(files) == {f"OAM-{t.x}-{t.y}-{t.z}.tif" for t in tiles}


def test_a_tile_that_is_not_an_image_is_requested_once_more(tmp_path):
    calls: list[int] = []

    async def download_tiles(*, geojson, out, **kwargs):
        calls.append(len(geojson["features"]))
        chips = Path(out) / "chips"
        chips.mkdir(exist_ok=True)
        if len(calls) == 1:
            (chips / f"OAM-{MIDDLE.x}-{MIDDLE.y}-{Z}.tif").write_bytes(b"<html>busy</html>")
        else:
            _tif(chips, MIDDLE)
        return str(chips)

    with patch("geomltoolkits.downloader.tms.download_tiles", download_tiles):
        files, _ = _download_chips("https://t.example/{z}/{x}/{y}", Z, None, {MIDDLE}, tmp_path)

    assert calls == [1, 1]
    with rasterio.open(files[f"OAM-{MIDDLE.x}-{MIDDLE.y}-{Z}.tif"]) as chip:
        assert chip.crs is not None


def test_chips_that_stay_blank_are_requested_once_more_and_left_out(tmp_path):
    def bands(*values):
        return np.stack([np.full((10, 10), v, dtype="uint8") for v in values])

    def black_except(kept_pixels):
        data = bands(0, 0, 0)
        data[:, 0, :kept_pixels] = 120
        return data

    chips = {
        "black": (bands(0, 0, 0), None, {}),
        "dark": (bands(8, 8, 8), None, {}),
        "white": (bands(255, 255, 255), None, {}),
        "light": (bands(247, 247, 247), None, {}),
        "nodata": (bands(120, 120, 120), 120, {}),
        "black_99": (black_except(1), None, {}),
        "black_grey_alpha": (bands(0, 255), None, {"alpha": "YES"}),
        "white_palette": (
            bands(0),
            None,
            {"photometric": "PALETTE", "colormap": {0: (255, 255, 255, 255)}},
        ),
        "ground_palette": (
            bands(0),
            None,
            {"photometric": "PALETTE", "colormap": {0: (140, 150, 120, 255)}},
        ),
        "ground": (bands(140, 150, 120), None, {}),
        "dark_in_two_bands": (bands(5, 6, 30), None, {}),
        "above_dark": (bands(9, 9, 9), None, {}),
        "below_light": (bands(246, 246, 246), None, {}),
        "black_98": (black_except(2), None, {}),
    }
    blank_kinds = {
        "black",
        "dark",
        "white",
        "light",
        "nodata",
        "black_99",
        "black_grey_alpha",
        "white_palette",
    }
    tiles = {kind: mercantile.Tile(MIDDLE.x + i, MIDDLE.y, Z) for i, kind in enumerate(chips)}
    calls: list[int] = []

    async def download_tiles(*, geojson, out, **kwargs):
        calls.append(len(geojson["features"]))
        directory = Path(out) / "chips"
        directory.mkdir(exist_ok=True)
        for kind, (data, nodata, options) in chips.items():
            _tif(directory, tiles[kind], data, nodata, **options)
        (directory / f"{chip_name(tiles['black'])}.aux.xml").write_text("<PAMDataset/>")
        return str(directory)

    with patch("geomltoolkits.downloader.tms.download_tiles", download_tiles):
        files, blank = _download_chips(
            "https://t.example/{z}/{x}/{y}", Z, None, set(tiles.values()), tmp_path
        )

    assert calls == [len(chips), len(blank_kinds)]
    assert set(files) == {chip_name(tiles[kind]) for kind in chips.keys() - blank_kinds}
    assert blank == {chip_name(tiles[kind]) for kind in blank_kinds}
    assert all(path.exists() for path in files.values())
    assert not list((tmp_path / "chips").glob(f"{chip_name(tiles['black'])}*"))


def test_a_tile_that_is_blank_only_at_first_is_kept(tmp_path):
    calls: list[int] = []

    async def download_tiles(*, geojson, out, **kwargs):
        calls.append(len(geojson["features"]))
        chips = Path(out) / "chips"
        chips.mkdir(exist_ok=True)
        value = 0 if len(calls) == 1 else 120
        _tif(chips, MIDDLE, np.full((3, 10, 10), value, dtype="uint8"))
        return str(chips)

    with patch("geomltoolkits.downloader.tms.download_tiles", download_tiles):
        files, blank = _download_chips("https://t.example/{z}/{x}/{y}", Z, None, {MIDDLE}, tmp_path)

    assert calls == [1, 1]
    assert blank == set()
    with rasterio.open(files[chip_name(MIDDLE)]) as chip:
        assert chip.read().min() == 120


def test_a_blank_tile_that_then_fails_counts_as_failed(tmp_path):
    calls: list[int] = []

    async def download_tiles(*, geojson, out, **kwargs):
        calls.append(len(geojson["features"]))
        chips = Path(out) / "chips"
        chips.mkdir(exist_ok=True)
        if len(calls) == 1:
            _tif(chips, MIDDLE, np.zeros((3, 10, 10), dtype="uint8"))
        return str(chips)

    with patch("geomltoolkits.downloader.tms.download_tiles", download_tiles):
        result = _download_chips("https://t.example/{z}/{x}/{y}", Z, None, {MIDDLE}, tmp_path)

    assert calls == [1, 1]
    assert result == ({}, set())


def test_large_downloads_go_in_batches(tmp_path):
    tiles = {MIDDLE, mercantile.Tile(MIDDLE.x + 1, MIDDLE.y, Z)}
    calls: list[int] = []
    limits: list[int] = []

    async def download_tiles(*, geojson, out, max_concurrency, **kwargs):
        calls.append(len(geojson["features"]))
        limits.append(max_concurrency)
        chips = Path(out) / "chips"
        chips.mkdir(exist_ok=True)
        for feature in geojson["features"]:
            west, south, east, north = shape(feature["geometry"]).bounds
            tile = mercantile.tile((west + east) / 2, (south + north) / 2, Z)
            _tif(chips, tile)
        return str(chips)

    with (
        patch("geomltoolkits.downloader.tms.download_tiles", download_tiles),
        patch("datasets.tasks.TILE_DOWNLOAD_BATCH", 1),
    ):
        files, _ = _download_chips("https://t.example/{z}/{x}/{y}", Z, None, tiles, tmp_path)

    assert calls == [1, 1]
    assert limits == [20, 20]
    assert set(files) == {f"OAM-{t.x}-{t.y}-{t.z}.tif" for t in tiles}


def test_far_apart_areas_list_only_their_own_tiles():
    far_tile = mercantile.Tile(MIDDLE.x + 20000, MIDDLE.y + 20000, Z)
    near, far = (box(*mercantile.bounds(t)).buffer(-1e-7) for t in (MIDDLE, far_tile))

    assert area_tiles(MultiPolygon([near, far]), Z) == {MIDDLE, far_tile}


def test_each_footprint_picks_only_its_own_tile():
    from geomltoolkits.geometry.tiles import get_tiles

    tiles = sorted(BLOCK)[:3]

    picked = get_tiles(zoom=Z, geojson=footprints(tiles))

    assert sorted(picked) == tiles


@pytest.fixture
def aoi(user: OsmUser) -> AOI:
    return AOI.objects.create(geom=Polygon.from_bbox(_block_area().bounds), user=user)


def _build(client, aoi: AOI, **changes):
    payload = {
        "title": "Tile selection",
        "description": "buildings",
        "source_imagery": "https://tiles.example/{z}/{x}/{y}.png",
        "category": "buildings",
        "zoom": Z,
        "aoi_ids": [aoi.id],
        "label_tasks": ["semantic-segmentation"],
        "osm_tags": {"building": ["*"]},
        "keywords": ["building"],
        "geometry_types": ["polygon"],
        **changes,
    }
    return client.post("/api/v1/datasets/build/", data=payload, format="json")


@pytest.mark.parametrize(
    ("sent", "rings", "percent"),
    [({}, 1, 10), ({"neighbour_rings": 2, "negative_sample_percent": 100}, 2, 100)],
)
@patch("datasets.views.build_dataset")
def test_build_queues_the_tile_selection(mock_task, client, aoi, sent, rings, percent):
    response = _build(client, aoi, **sent)

    assert response.status_code == 202, response.content
    queued = mock_task.enqueue.call_args.kwargs
    assert (queued["neighbour_rings"], queued["negative_sample_percent"]) == (rings, percent)


@pytest.mark.parametrize(("sent", "dropped"), [({}, False), ({"drop_edge_tiles": True}, True)])
@patch("datasets.views.build_dataset")
def test_build_queues_whether_to_drop_edge_tiles(mock_task, client, aoi, sent, dropped):
    response = _build(client, aoi, **sent)

    assert response.status_code == 202, response.content
    assert mock_task.enqueue.call_args.kwargs["drop_edge_tiles"] is dropped


@pytest.mark.parametrize(
    "sent",
    [
        {"neighbour_rings": 3},
        {"neighbour_rings": -1},
        {"negative_sample_percent": 101},
        {"negative_sample_percent": -1},
    ],
)
@patch("datasets.views.build_dataset")
def test_build_rejects_a_tile_selection_out_of_range(mock_task, client, aoi, sent):
    response = _build(client, aoi, **sent)

    assert response.status_code == 400
    assert set(sent) <= set(response.json()["error"]["details"])
    mock_task.enqueue.assert_not_called()

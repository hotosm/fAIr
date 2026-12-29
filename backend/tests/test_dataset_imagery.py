from pathlib import Path
from unittest.mock import AsyncMock, MagicMock, patch

import mercantile
import pytest
from django.conf import settings
from django.contrib.gis.geos import Polygon
from fair.datasets import MaterializedDataset
from rest_framework.test import APIClient

from accounts.models import OsmUser
from datasets.models import AOI, Dataset
from datasets.serializers import DatasetSerializer
from datasets.tasks import _download_chips, _materialize_dataset_assets, build_dataset

POST_TMS = "https://tiles.example/post/{z}/{x}/{y}.png"
PRE_TMS = "https://tiles.example/pre/{z}/{x}/{y}.png"
_AOI_BOUNDS = (85.5, 27.6, 85.51, 27.61)


@pytest.fixture(autouse=True)
def _chips_cover_the_aoi():
    # The chips here are stand-in paths, so each one is given the AOI's bounds.
    with patch(
        "datasets.tasks.chip_bounds", side_effect=lambda chips: {c: _AOI_BOUNDS for c in chips}
    ):
        yield


@pytest.fixture
def aoi(user: OsmUser) -> AOI:
    polygon = Polygon(
        ((85.5, 27.6), (85.5, 27.61), (85.51, 27.61), (85.51, 27.6), (85.5, 27.6)), srid=4326
    )
    return AOI.objects.create(geom=polygon, user=user)


def _payload(aoi: AOI, **imagery: object) -> dict:
    return {
        "title": "Pokhara damage",
        "description": "pre and post",
        "category": "buildings",
        "zoom": 19,
        "aoi_ids": [aoi.id],
        "label_tasks": ["semantic-segmentation"],
        "osm_tags": {"building": ["*"]},
        "keywords": ["buildings"],
        "geometry_types": ["polygon"],
        **imagery,
    }


def _build(client: APIClient, aoi: AOI, **imagery: object):
    return client.post("/api/v1/datasets/build/", data=_payload(aoi, **imagery), format="json")


@pytest.mark.parametrize(
    ("imagery", "primary_url"),
    [({"post": POST_TMS, "pre": PRE_TMS}, POST_TMS), ({"pre": PRE_TMS, "post": POST_TMS}, PRE_TMS)],
    ids=["post first", "pre first"],
)
@patch("datasets.views.build_dataset")
def test_build_takes_the_first_request_input_as_primary(mock_task, client, aoi, imagery, primary_url):
    response = _build(client, aoi, imagery=imagery)
    assert response.status_code == 202, response.content
    assert response.json()["imagery"] == {"post": POST_TMS, "pre": PRE_TMS}
    stored = Dataset.objects.get(id=response.json()["id"])
    assert stored.primary_imagery == primary_url
    assert DatasetSerializer(stored).data["source_imagery"] == primary_url


@patch("datasets.views.build_dataset")
def test_build_reads_source_imagery_as_the_image_input(mock_task, client, aoi):
    response = _build(client, aoi, source_imagery=POST_TMS)
    assert response.status_code == 202, response.content
    assert Dataset.objects.get(id=response.json()["id"]).imagery == {"image": POST_TMS}


@pytest.mark.parametrize("imagery", [{}, {"imagery": {"image": POST_TMS}, "source_imagery": POST_TMS}])
@patch("datasets.views.build_dataset")
def test_build_needs_exactly_one_of_imagery_or_source_imagery(mock_task, client, aoi, imagery):
    response = _build(client, aoi, **imagery)
    assert response.status_code == 400
    assert "imagery" in response.json()["error"]["details"]
    mock_task.enqueue.assert_not_called()


@pytest.mark.parametrize(
    ("imagery", "message"),
    [
        ({"pre": "https://tiles.example/pre.png"}, "placeholders"),
        ({"Pre Event": PRE_TMS}, "lowercase letters"),
    ],
)
@patch("datasets.views.build_dataset")
def test_build_rejects_unusable_imagery(mock_task, client, aoi, imagery, message):
    response = _build(client, aoi, imagery=imagery)
    assert response.status_code == 400
    assert message in str(response.json()["error"]["details"]["imagery"])
    mock_task.enqueue.assert_not_called()


@patch("datasets.views.build_dataset")
def test_build_stores_a_cog_tile_url_longer_than_200_characters(mock_task, client, aoi):
    prefix = "https://titiler.example/cog/tiles/WebMercatorQuad/{z}/{x}/{y}?url="
    url = prefix + "a" * (500 - len(prefix))
    response = _build(client, aoi, imagery={"image": url})
    assert response.status_code == 202, response.content
    assert Dataset.objects.get(id=response.json()["id"]).imagery == {"image": url}


@pytest.mark.parametrize(
    ("imagery", "field"),
    [
        ({"source_imagery": "http://10.0.0.5/tiles/{z}/{x}/{y}.png"}, "source_imagery"),
        ({"imagery": {"post": POST_TMS, "pre": "http://169.254.169.254/{z}/{x}/{y}"}}, "imagery"),
    ],
)
@patch("datasets.views.build_dataset")
def test_build_rejects_imagery_on_a_private_host(mock_task, client, aoi, imagery, field):
    response = _build(client, aoi, **imagery)
    assert response.status_code == 400
    assert field in response.json()["error"]["details"]
    mock_task.enqueue.assert_not_called()


def _dataset(user: OsmUser, aoi: AOI) -> Dataset:
    dataset = Dataset.objects.create(
        stac_id="pokhara-damage",
        title="Pokhara damage",
        imagery={"post": POST_TMS, "pre": PRE_TMS}, primary_input="post",
        status=Dataset.Status.BUILDING,
        user=user,
    )
    aoi.dataset = dataset
    aoi.save(update_fields=["dataset"])
    return dataset


def _materialize(dataset: Dataset):
    with patch("datasets.tasks.write_bundle", return_value={}):
        built, _ = _materialize_dataset_assets(
            dataset,
            zoom=19,
            geometry_types=["polygon"],
            osm_tags={"building": ["*"]},
            labels_url=None,
            labels_file_uri=None,
            class_property="class",
            bundle_dir=Path("unused"),
            imagery_quality="high",
            tile_size=None,
        )
    return built


def _downloads(extra_by_url: dict[str, list[str]]):
    def download(url, _zoom, _tile_size, tiles, _local_dir):
        names = [f"OAM-{t.x}-{t.y}-{t.z}.tif" for t in tiles] + extra_by_url[url]
        return {name: Path(name) for name in names}, set()

    return download


_BUILDING = {
    "type": "Feature",
    "properties": {"osm_id": 1, "osm_type": "way", "tags": {"building": "yes"}},
    "geometry": {
        "type": "Polygon",
        "coordinates": [[[85.502, 27.602], [85.503, 27.602], [85.503, 27.603], [85.502, 27.602]]],
    },
}


@patch("datasets.tasks.UPath", side_effect=lambda uri: MagicMock(name=uri))
@patch("datasets.tasks._fetch_osm_features", MagicMock(return_value=[_BUILDING]))
def test_materialize_keeps_the_tiles_every_input_has(mock_upath, user, aoi):
    dataset = _dataset(user, aoi)
    files = {POST_TMS: ["OAM-1-3-19.tif"], PRE_TMS: ["OAM-1-4-19.tif"]}
    with (
        patch("datasets.tasks._download_chips", side_effect=_downloads(files)) as download,
        patch("datasets.tasks.upload_chips") as upload,
    ):
        chips_hrefs = _materialize(dataset).chips_dirs

    assert {call.args[0] for call in download.call_args_list} == {POST_TMS, PRE_TMS}
    first_call, second_call = download.call_args_list
    assert first_call.args[1:4] == second_call.args[1:4]
    requested = {f"OAM-{t.x}-{t.y}-{t.z}.tif" for t in first_call.args[3]}
    assert [call.args[1] for call in upload.call_args_list] == [requested, requested]
    assert set(chips_hrefs) == {"post", "pre"}
    assert "datasets/pokhara-damage/chips-pre" in chips_hrefs["pre"]


@patch("datasets.tasks.UPath", MagicMock())
@patch("datasets.tasks._fetch_osm_features", MagicMock(return_value=[_BUILDING]))
def test_materialize_fails_when_an_input_misses_a_label_tile(user, aoi):
    dataset = _dataset(user, aoi)
    files = [({"OAM-1-2-19.tif": Path("a")}, set()), ({"OAM-1-3-19.tif": Path("b")}, set())]
    with (
        patch("datasets.tasks._download_chips", side_effect=files),
        patch("datasets.tasks._outside_imagery", return_value=set()),
        patch("datasets.tasks.upload_chips"),
        pytest.raises(RuntimeError, match="tiles with labels failed to download from post"),
    ):
        _materialize(dataset)


@patch("shared.storage.presigned_get_url", side_effect=lambda key: f"https://signed/{key}")
def test_assets_link_the_chips_of_each_input(mock_sign, user):

    paired = Dataset.objects.create(
        stac_id="paired",
        title="Paired",
        imagery={"post": POST_TMS, "pre": PRE_TMS}, primary_input="post",
        status=Dataset.Status.BUILT,
        user=user,
    )
    single = Dataset.objects.create(
        stac_id="single", title="Single", imagery={"image": POST_TMS}, primary_input="image", status=Dataset.Status.BUILT, user=user
    )

    paired_chips = DatasetSerializer(paired).data["assets"]["chips"]
    assert [paired_chips[name].rsplit("/", 1)[-1] for name in ("post", "pre")] == ["chips-post", "chips-pre"]
    assert DatasetSerializer(single).data["assets"]["chips"]["image"].endswith("datasets/single/chips")


@pytest.mark.parametrize("field", ["imagery", "source_imagery"])
def test_patching_a_dataset_rejects_imagery(client, user, field):
    dataset = Dataset.objects.create(
        stac_id="fixed", title="Fixed", imagery={"image": POST_TMS}, primary_input="image", user=user
    )
    value = {"image": PRE_TMS} if field == "imagery" else PRE_TMS
    response = client.patch(f"/api/v1/datasets/{dataset.id}/", data={field: value}, format="json")
    assert response.status_code == 400
    assert field in response.json()["error"]["details"]
    dataset.refresh_from_db()
    assert dataset.imagery == {"image": POST_TMS}


def test_a_long_input_name_is_rejected(client, aoi):
    response = _build(client, aoi, imagery={"a" * 65: POST_TMS})
    assert response.status_code == 400
    assert "longer than 64" in str(response.json()["error"]["details"])


@patch("modelregistry.tasks.mirror_stac_assets_task")
@patch("datasets.tasks.for_user")
@patch("datasets.tasks._materialize_dataset_assets")
def test_build_registers_the_primary_imagery_as_source_imagery(mock_materialize, mock_for_user, mock_mirror, user, aoi):
    dataset = _dataset(user, aoi)
    dataset.imagery = {"pre": PRE_TMS, "post": POST_TMS}
    dataset.save(update_fields=["imagery"])
    mock_materialize.return_value = (
        MaterializedDataset(
            chips_dirs={"post": "s3://c/post", "pre": "s3://c/pre"},
            labels_file="s3://c/labels",
            geometry={},
            bbox=[0, 0, 1, 1],
            label_properties=["building"],
            label_classes=[{"name": "building", "classes": ["yes"]}],
            geometry_types=["polygon"],
            labels_outside_imagery=2,
        ),
        {"labels_parquet": Path("/tmp/b/labels.parquet")},
    )
    mock_for_user.return_value.register_dataset.return_value = dataset.stac_id

    build_dataset.call(
        dataset_id=dataset.id,
        description="damage",
        label_tasks=["segmentation"],
        keywords=["building"],
        osm_tags={"building": ["*"]},
        label_type="vector",
        zoom=19,
        geometry_types=["polygon"],
        providers=[{"name": "UN Mappers", "roles": ["producer"]}],
    )

    params = mock_for_user.return_value.register_dataset.call_args.args[0]
    assert params.source_imagery == POST_TMS
    assert params.imagery_hrefs == {"post": POST_TMS, "pre": PRE_TMS}
    assert params.label_properties == ["building"]
    assert params.label_classes == [{"name": "building", "classes": ["yes"]}]
    assert params.license_id == "ODbL-1.0"
    assert params.providers == [
        {"name": "UN Mappers", "roles": ["producer"]},
        {"name": user.username, "roles": ["processor"]},
    ]
    assert params.bundle_hrefs == {"labels_parquet": "/tmp/b/labels.parquet"}
    assert (params.neighbour_rings, params.negative_sample_percent) == (1, 10)
    assert params.labels_outside_imagery == 2


@patch("datasets.tasks._materialize_dataset_assets", side_effect=RuntimeError("no tile has every input"))
def test_a_failed_build_marks_the_dataset_failed_with_the_error(mock_materialize, user, aoi):
    dataset = _dataset(user, aoi)

    with pytest.raises(RuntimeError):
        build_dataset.call(
            dataset_id=dataset.id,
            description="damage",
            label_tasks=["segmentation"],
            keywords=["building"],
            label_type="vector",
            zoom=19,
            geometry_types=["polygon"],
        )

    dataset.refresh_from_db()
    assert dataset.status == Dataset.Status.FAILED
    assert dataset.error == "RuntimeError: no tile has every input"


@patch("datasets.tasks.UPath", MagicMock())
@patch("datasets.tasks._fetch_osm_features", MagicMock(return_value=[_BUILDING]))
def test_the_bundle_gets_only_the_tiles_every_input_has(user, aoi, settings):
    settings.PMTILES_MIN_ZOOM = 12
    dataset = _dataset(user, aoi)
    files = {POST_TMS: ["OAM-1-3-19.tif"], PRE_TMS: ["OAM-1-4-19.tif"]}
    with (
        patch("datasets.tasks._download_chips", side_effect=_downloads(files)) as download,
        patch("datasets.tasks.upload_chips"),
        patch("datasets.tasks.write_bundle", return_value={}) as write,
    ):
        _materialize_dataset_assets(
            dataset,
            zoom=19,
            geometry_types=["polygon"],
            osm_tags={"building": ["*"]},
            labels_url=None,
            labels_file_uri=None,
            class_property="class",
            bundle_dir=Path("unused"),
            imagery_quality="high",
            tile_size=None,
        )

    chips_by_input = write.call_args.args[0]
    assert sorted(chips_by_input) == ["post", "pre"]
    requested = {f"OAM-{t.x}-{t.y}-{t.z}" for t in download.call_args.args[3]}
    assert {name: set(chips) for name, chips in chips_by_input.items()} == {"post": requested, "pre": requested}
    assert write.call_args.kwargs["min_zoom"] == 12


def _chip(directory: Path, size: int) -> None:
    import mercantile
    import numpy as np
    import rasterio
    from rasterio.transform import from_bounds

    directory.mkdir(parents=True)
    transform = from_bounds(*mercantile.bounds(1, 2, 19), size, size)
    profile = {"driver": "GTiff", "width": size, "height": size, "count": 3, "dtype": "uint8"}
    profile |= {"crs": "EPSG:4326", "transform": transform}
    with rasterio.open(directory / "OAM-1-2-19.tif", "w", **profile) as chip:
        chip.write(np.full((3, size, size), 120, dtype="uint8"))


def _download(tms: str, tile_size: int | None, chip_size: int, tmp_path: Path) -> tuple[dict, AsyncMock]:
    _chip(tmp_path / "chips", chip_size)
    download = AsyncMock(return_value=str(tmp_path / "chips"))
    with patch("geomltoolkits.downloader.tms.download_tiles", download):
        files, _ = _download_chips(tms, 19, tile_size, {mercantile.Tile(1, 2, 19)}, tmp_path)
    return files, download


def test_chips_are_requested_at_the_tile_size_keeping_the_url_query(tmp_path):
    size = settings.TILE_SIZE_MIN
    files, download = _download(f"{POST_TMS}?assets=visual", size, size, tmp_path)

    assert download.call_args.kwargs["tms"] == f"{POST_TMS}?assets=visual&tilesize={size}"
    assert list(files) == ["OAM-1-2-19.tif"]


def test_without_a_tile_size_chips_keep_the_server_url_and_size(tmp_path):
    files, download = _download(POST_TMS, None, settings.TILE_SIZE_MIN, tmp_path)

    assert download.call_args.kwargs["tms"] == POST_TMS
    assert list(files) == ["OAM-1-2-19.tif"]


def test_a_chip_of_another_size_fails_the_download(tmp_path):
    size = settings.TILE_SIZE_MIN
    with pytest.raises(RuntimeError, match=f"not {size * 2}x{size * 2}"):
        _download(POST_TMS, size * 2, size, tmp_path)


def test_an_imagery_url_that_sets_tilesize_is_refused(tmp_path):
    size = settings.TILE_SIZE_MIN
    with pytest.raises(ValueError, match="already sets tilesize"):
        _download_chips(f"{POST_TMS}?tilesize={size}", 19, size, {mercantile.Tile(1, 2, 19)}, tmp_path)


@pytest.mark.parametrize(("sent", "queued"), [({}, None), ({"tile_size": settings.TILE_SIZE_MIN}, settings.TILE_SIZE_MIN)])
@patch("datasets.views.build_dataset")
def test_build_queues_the_tile_size(mock_task, client, aoi, sent, queued):
    response = _build(client, aoi, source_imagery=POST_TMS, **sent)

    assert response.status_code == 202, response.content
    assert mock_task.enqueue.call_args.kwargs["tile_size"] == queued


@pytest.mark.parametrize("size", [settings.TILE_SIZE_MIN - 1, settings.TILE_SIZE_MAX + 1])
@patch("datasets.views.build_dataset")
def test_build_rejects_a_tile_size_out_of_range(mock_task, client, aoi, size):
    response = _build(client, aoi, source_imagery=POST_TMS, tile_size=size)

    assert response.status_code == 400
    assert "tile_size" in response.json()["error"]["details"]
    mock_task.enqueue.assert_not_called()

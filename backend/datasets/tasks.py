import asyncio
import itertools
import json
import logging
import shutil
import tempfile
import time
from datetime import timedelta
from pathlib import Path
from typing import Any, Literal, cast

import mercantile
import pystac
from django.conf import settings
from django.utils import timezone
from django_tasks import task
from fair.bundle import (
    DEFAULT_IMAGERY_FORMAT,
    DEFAULT_IMAGERY_QUALITY,
    chip_bounds,
    index_chips,
    read_labels,
    write_bundle,
)
from fair.datasets import (
    DEFAULT_CLASS_PROPERTY,
    MaterializedDataset,
    label_classes_of,
    label_geometry_types,
    label_overviews_of,
    osm_label_features,
    select_labels,
)
from fair.osm import Bounds, Engine, OSMFetchError, features_on_chips, fetch_osm
from shapely.geometry import shape
from upath import UPath

from accounts.models import OsmUser
from shared.chips import (
    chip_files,
    chips_every_input_has,
    is_blank,
    require_tile_size,
    upload_chips,
    with_tile_size,
)
from shared.integrations.stac import (
    DATASETS_COLLECTION,
    get_dataset,
    invalidate_stac_cache,
    publish_item,
)
from shared.integrations.zenml import for_user, get_master_client
from shared.storage import BackendDatasetPaths, StoragePaths, bundle_files

from .label_sources import download_labels
from .models import AOI, Dataset
from .tile_selection import (
    DEFAULT_NEGATIVE_SAMPLE_PERCENT,
    DEFAULT_NEIGHBOUR_RINGS,
    area_tiles,
    chip_name,
    footprints,
    select_tiles,
    tiles_area,
    tiles_inside,
)

logger = logging.getLogger(__name__)

OSM_LICENSE = "ODbL-1.0"
CUSTOM_LABELS_LICENSE = "CC-BY-4.0"
HF_LINK_TITLE = "Hugging Face"
HF_BUNDLE_ASSETS = ("labels_parquet", "tiles_parquet", "imagery_pmtiles")
# geomltoolkits starts every tile of a call at once; large calls time out waiting for a connection
TILE_DOWNLOAD_BATCH = 2000
# geomltoolkits defaults to 100 requests at a time; fewer keep the load on the imagery server low
TILE_DOWNLOAD_CONCURRENCY = 20
# HOT's imagery server can answer black for a while where it has imagery.
BLANK_LABEL_RETRIES, BLANK_LABEL_RETRY_WAIT_S = 3, 30


class BuildCancelledError(Exception):
    pass


def _ensure_build_continues(dataset: Dataset) -> None:
    if not Dataset.objects.filter(pk=dataset.pk, status=Dataset.Status.BUILDING).exists():
        raise BuildCancelledError
    limit = timedelta(seconds=settings.DATASET_BUILD_TIMEOUT)
    if timezone.now() - dataset.created_at > limit:
        raise TimeoutError(f"Build ran longer than {limit}")


def _item_providers(user: OsmUser, providers: list[dict[str, Any]] | None) -> list[dict[str, Any]]:
    account = user.stac_producer()
    if not providers:
        return [account]
    # The item's citation names its first provider.
    ordered = sorted(providers, key=lambda provider: "producer" not in provider["roles"])
    if any(provider["name"] == account["name"] for provider in ordered):
        return ordered
    return [*ordered, {**account, "roles": ["processor"]}]


@task(queue_name="datasets")
def build_dataset(
    *,
    dataset_id: int,
    description: str,
    label_tasks: list[str],
    keywords: list[str],
    label_type: str,
    zoom: int,
    geometry_types: list[str],
    osm_tags: dict[str, list[str]] | None = None,
    osm_source: Engine = "raw-data",
    labels_url: str | None = None,
    labels_file_uri: str | None = None,
    labels_license: str | None = None,
    providers: list[dict[str, Any]] | None = None,
    class_property: str = DEFAULT_CLASS_PROPERTY,
    imagery_quality: str = DEFAULT_IMAGERY_QUALITY,
    imagery_format: str = DEFAULT_IMAGERY_FORMAT,
    tile_size: int | None = None,
    neighbour_rings: int = DEFAULT_NEIGHBOUR_RINGS,
    negative_sample_percent: int = DEFAULT_NEGATIVE_SAMPLE_PERCENT,
    drop_edge_tiles: bool = False,
) -> None:
    """Materialize chips + labels for the AOIs attached to `dataset_id`,
    upload to S3, and register the result as a STAC dataset item.
    """
    from fair.stac.builders import DatasetItemParams

    try:
        dataset = Dataset.objects.get(id=dataset_id)
        with tempfile.TemporaryDirectory(prefix=f"fair-bundle-{dataset_id}-") as bundle_dir:
            try:
                _ensure_build_continues(dataset)
                built, bundle = _materialize_dataset_assets(
                    dataset,
                    zoom=zoom,
                    geometry_types=geometry_types,
                    osm_tags=osm_tags,
                    osm_source=osm_source,
                    labels_url=labels_url,
                    labels_file_uri=labels_file_uri,
                    class_property=class_property,
                    bundle_dir=Path(bundle_dir),
                    imagery_quality=imagery_quality,
                    imagery_format=imagery_format,
                    tile_size=tile_size,
                    neighbour_rings=neighbour_rings,
                    negative_sample_percent=negative_sample_percent,
                    drop_edge_tiles=drop_edge_tiles,
                )
                params = DatasetItemParams(
                    label_type=cast(Literal["vector", "raster"], label_type),
                    label_tasks=label_tasks,
                    label_classes=built.label_classes,
                    label_properties=built.label_properties,
                    keywords=keywords,
                    chips_hrefs=built.chips_dirs,
                    labels_href=built.labels_file,
                    title=dataset.title,
                    description=description,
                    user_id=str(dataset.user.osm_id),
                    item_id=dataset.stac_id,
                    providers=_item_providers(dataset.user, providers),
                    source_imagery=dataset.primary_imagery,
                    imagery_hrefs=dict(dataset.imagery),
                    geometry=built.geometry,
                    bbox=built.bbox,
                    geometry_types=cast(
                        list[Literal["point", "line", "polygon"]], built.geometry_types
                    ),
                    license_id=OSM_LICENSE if osm_tags else labels_license or CUSTOM_LABELS_LICENSE,
                    bundle_hrefs={key: str(path) for key, path in bundle.items()},
                    neighbour_rings=neighbour_rings,
                    negative_sample_percent=negative_sample_percent,
                    labels_outside_imagery=built.labels_outside_imagery,
                    label_count=built.label_count,
                    label_overviews=built.label_overviews,
                    page_url=f"{settings.FRONTEND_URL}/datasets/{dataset.id}",
                )
                _ensure_build_continues(dataset)
                client = for_user(str(dataset.user.osm_id))
                published_id = client.register_dataset(params, paths=BackendDatasetPaths)
                built_rows = Dataset.objects.filter(
                    pk=dataset.pk, status=Dataset.Status.BUILDING
                ).update(
                    stac_id=published_id, status=Dataset.Status.BUILT, last_modified=timezone.now()
                )
                if not built_rows:
                    get_master_client().delete_dataset(published_id)
                    invalidate_stac_cache(DATASETS_COLLECTION, published_id)
                    raise BuildCancelledError
                invalidate_stac_cache(DATASETS_COLLECTION, published_id)
                from modelregistry.tasks import mirror_stac_assets_task

                mirror_stac_assets_task.enqueue(
                    collection_id=DATASETS_COLLECTION, item_id=published_id
                )
            except BuildCancelledError:
                logger.info("dataset build for %s stopped: it is no longer building", dataset_id)
            except Exception as exc:
                logger.exception("dataset build failed for %s", dataset_id)
                Dataset.objects.filter(pk=dataset.pk, status=Dataset.Status.BUILDING).update(
                    status=Dataset.Status.FAILED,
                    error=f"{type(exc).__name__}: {exc}",
                    last_modified=timezone.now(),
                )
                raise
    finally:
        if labels_file_uri:
            UPath(labels_file_uri).unlink(missing_ok=True)


@task(queue_name="datasets")
def publish_dataset_to_hf(*, dataset_id: int) -> None:
    """Publish a built dataset to the Hugging Face Hub as a private repo named after it."""
    from fair.hf import publish_dataset

    dataset = Dataset.objects.get(id=dataset_id, status=Dataset.Status.BUILT)
    item = get_dataset(dataset.stac_id)
    files = bundle_files(item.assets, HF_BUNDLE_ASSETS)
    if files is None:
        raise ValueError(f"Dataset {dataset_id} has no {', '.join(HF_BUNDLE_ASSETS)} to publish")
    with tempfile.TemporaryDirectory(prefix=f"fair-hf-{dataset_id}-") as tmp:
        bundle = {}
        for key, source in files.items():
            bundle[key] = Path(tmp) / key
            with source.open("rb") as reader, bundle[key].open("wb") as writer:
                shutil.copyfileobj(reader, writer)
        url = publish_dataset(
            item,
            bundle,
            f"{settings.HF_DATASET_ORG}/{dataset.stac_id}",
            token=settings.HF_TOKEN,
        )
    # Read again: publishing takes minutes, and the item can change meanwhile.
    item = get_dataset(dataset.stac_id)
    item.links = [link for link in item.links if link.rel != "alternate"]
    item.add_link(
        pystac.Link(rel="alternate", target=url, media_type="text/html", title=HF_LINK_TITLE)
    )
    publish_item(DATASETS_COLLECTION, item)
    logger.info("dataset %s published to %s", dataset_id, url)


def _materialize_dataset_assets(
    dataset: Dataset,
    *,
    zoom: int,
    geometry_types: list[str],
    osm_tags: dict[str, list[str]] | None,
    labels_url: str | None,
    labels_file_uri: str | None,
    class_property: str,
    bundle_dir: Path,
    imagery_quality: str,
    tile_size: int | None,
    imagery_format: str = DEFAULT_IMAGERY_FORMAT,
    osm_source: Engine = "raw-data",
    neighbour_rings: int = DEFAULT_NEIGHBOUR_RINGS,
    negative_sample_percent: int = DEFAULT_NEGATIVE_SAMPLE_PERCENT,
    drop_edge_tiles: bool = False,
) -> tuple[MaterializedDataset, dict[str, Path]]:
    from django.contrib.gis.db.models import Union as GeomUnion

    aois: list[AOI] = list(dataset.aois.all())
    if not aois:
        raise RuntimeError(f"Dataset {dataset.id} has no AOIs to materialize")

    stac_id = str(dataset.stac_id)
    imagery: dict[str, str] = dataset.imagery  # type: ignore[assignment]
    prefixes = {name: UPath(StoragePaths.dataset_chips_dir_uri(stac_id, name)) for name in imagery}
    labels_prefix = UPath(StoragePaths.dataset_labels_dir_uri(stac_id))
    labels_file = labels_prefix / StoragePaths.LABELS_GEOJSON_FILENAME

    union = dataset.aois.aggregate(geom=GeomUnion("geom"))["geom"]
    geometry: dict[str, Any] = json.loads(union.geojson)
    if geometry["type"] == "Polygon":
        geometry = {"type": "MultiPolygon", "coordinates": [geometry["coordinates"]]}
    bbox = [float(v) for v in union.extent]

    if not (labels_url or labels_file_uri or osm_tags):
        raise ValueError(f"Dataset {dataset.id} needs osm_tags, labels_url or labels_file_uri")
    tags = osm_tags or {}
    candidates = area_tiles(shape(geometry), zoom)
    if drop_edge_tiles:
        candidates = tiles_inside(candidates, shape(geometry))
        if not candidates:
            raise ValueError(
                f"Dataset {dataset.id}: every zoom {zoom} tile crosses the edge of the AOIs; "
                "build it without drop_edge_tiles"
            )
    tile_bounds: list[Bounds] = [tuple(mercantile.bounds(t)) for t in candidates]
    area = tiles_area(candidates)
    with tempfile.TemporaryDirectory(prefix=f"fair-build-{dataset.id}-") as tmp:
        # Unusable labels fail before any download.
        selected = _select_source_labels(
            labels_url,
            labels_file_uri,
            Path(tmp),
            area,
            geometry_types,
            class_property,
        )
        if selected is None:
            fetched = _fetch_osm_features(
                osm_source, tags, geometry_types, area, Path(tmp) / "osm.geojson"
            )
            source_features = features_on_chips(osm_label_features(fetched, tags), tile_bounds)
        else:
            source_features = selected
        labelled, ring, negatives = select_tiles(
            candidates, source_features, neighbour_rings, negative_sample_percent, stac_id
        )
        if not labelled:
            raise ValueError(f"Dataset {dataset.id}: no label touches a tile of the AOIs")
        logger.info(
            "Dataset %s: %d of %d tiles selected: %d with labels, %d around them, %d sampled",
            dataset.id,
            len(labelled) + len(ring) + len(negatives),
            len(candidates),
            len(labelled),
            len(ring),
            len(negatives),
        )
        downloads, blanks = {}, {}
        for name, url in imagery.items():
            downloads[name], blanks[name] = _download_chips(
                url, zoom, tile_size, labelled | ring | negatives, Path(tmp) / name
            )
            for _retry in range(BLANK_LABEL_RETRIES):
                retried = {t for t in labelled if chip_name(t) in blanks[name]}
                if not retried:
                    break
                time.sleep(BLANK_LABEL_RETRY_WAIT_S)
                found, _ = _download_chips(
                    url, zoom, tile_size, retried, Path(tmp) / "retries" / name
                )
                downloads[name] |= found
                blanks[name] -= found.keys()
        for name, files in downloads.items():
            blank = blanks[name]
            done = files.keys() | blank
            missing = [t for t in labelled if chip_name(t) not in done]
            outside = _outside_imagery(imagery[name], tile_size, missing) if missing else set()
            outside |= {chip_name(t) for t in labelled} & blank
            if failed := sorted({chip_name(t) for t in missing} - outside):
                raise RuntimeError(
                    f"Dataset {dataset.id}: {len(failed)} tiles with labels failed to "
                    f"download from {name}, such as {', '.join(failed[:5])}"
                )
            if len(outside) == len(labelled):
                raise ValueError(f"Dataset {dataset.id}: no tile with labels has imagery in {name}")
            if outside:
                logger.warning(
                    "Dataset %s: %d tiles with labels lie outside the imagery of %s",
                    dataset.id,
                    len(outside),
                    name,
                )
            if blank:
                logger.warning(
                    "Dataset %s: %d tiles from %s are blank and left out",
                    dataset.id,
                    len(blank),
                    name,
                )
            if lost := len({chip_name(t) for t in ring | negatives} - set(files) - blank):
                logger.warning(
                    "Dataset %s: %d tiles without labels failed to download from %s",
                    dataset.id,
                    lost,
                    name,
                )
        _ensure_build_continues(dataset)
        shared = chips_every_input_has(downloads, f"Dataset {dataset.id}")
        local_chips = {
            name: {chip: files[chip] for chip in shared} for name, files in downloads.items()
        }
        for name, files in local_chips.items():
            upload_chips(files, shared, prefixes[name])

        chips_by_input = {name: index_chips(files.values()) for name, files in local_chips.items()}
        bounds = list(chip_bounds(next(iter(chips_by_input.values()))).values())
        features = features_on_chips(source_features, bounds)
        names = list(tags) if selected is None else class_property.split(",")
        if not features:
            raise ValueError(f"Dataset {dataset.id}: the labels don't intersect any chip")
        left_out = len(source_features) - len(features)
        if left_out:
            logger.warning(
                "Dataset %s: %d labels lie only on tiles outside the imagery and are left out",
                dataset.id,
                left_out,
            )
        label_classes = label_classes_of(features, names)

        bundle = write_bundle(
            chips_by_input,
            features,
            [cls["name"] for cls in label_classes],
            bundle_dir,
            imagery_quality,
            min_zoom=settings.PMTILES_MIN_ZOOM,
            imagery_format=imagery_format,
        )

    (labels_prefix / StoragePaths.AOI_FILENAME).write_text(json.dumps(geometry))
    labels_file.write_text(json.dumps({"type": "FeatureCollection", "features": features}))

    chips_hrefs = {name: str(prefix) for name, prefix in prefixes.items()}
    logger.info(
        "Dataset %s: %d AOIs, %d chip files per input -> chips %s, labels %s (%d features)",
        dataset.id,
        len(aois),
        len(shared),
        chips_hrefs,
        labels_prefix,
        len(features),
    )
    materialized = MaterializedDataset(
        chips_dirs=chips_hrefs,
        labels_file=str(labels_prefix),
        geometry=geometry,
        bbox=bbox,
        label_properties=[cls["name"] for cls in label_classes],
        label_classes=label_classes,
        geometry_types=label_geometry_types(features),
        labels_outside_imagery=left_out,
        label_count=len(features),
        label_overviews=label_overviews_of(features, names),
    )
    return materialized, bundle


def _fetch_osm_features(
    engine: Engine,
    tags: dict[str, list[str]],
    geometry_types: list[str],
    area: dict[str, Any],
    target: Path,
) -> list[dict[str, Any]]:
    """The OSM features matching `tags` that intersect `area`, in one query."""
    try:
        fetch_osm(
            engine,
            tags,
            geometry_types,
            area,
            target,
            raw_data_api_url=settings.RAW_DATA_API_URL,
            postpass_api_url=settings.POSTPASS_API_URL,
            timeout_s=settings.OSM_FETCH_TIMEOUT,
        )
    except OSMFetchError as exc:
        # The engine's error can quote the query, so the dataset's error is only a summary.
        raise RuntimeError(f"Fetching the OSM labels from {engine} failed") from exc
    return json.loads(target.read_bytes()).get("features", [])


def _select_source_labels(
    labels_url: str | None,
    labels_file_uri: str | None,
    workdir: Path,
    geometry: dict[str, Any],
    geometry_types: list[str],
    class_property: str,
) -> list[dict[str, Any]] | None:
    if not (labels_url or labels_file_uri):
        return None
    if labels_url:
        download_labels(labels_url, workdir / "labels")
    source = workdir / "labels" if labels_url else UPath(labels_file_uri)
    names = class_property.split(",")
    labels = read_labels(source.read_bytes(), shape(geometry), names)
    for name in names:
        if name in labels.columns:
            labels[name] = labels[name].astype("string")
    collection = labels.to_geo_dict(drop_id=True)
    return select_labels(collection, geometry, geometry_types, names)


def _download_chips(
    tms: str, zoom: int, tile_size: int | None, tiles: set[mercantile.Tile], local_dir: Path
) -> tuple[dict[str, Path], set[str]]:
    """Download `tiles`, asking twice for failed or blank ones; returns files and blank chips."""
    from geomltoolkits.downloader.tms import download_tiles

    files: dict[str, Path] = {}
    for _attempt in range(2):
        blank: set[str] = set()
        pending = sorted(t for t in tiles if chip_name(t) not in files)
        for batch in itertools.batched(pending, TILE_DOWNLOAD_BATCH):
            chips_dir = asyncio.run(
                download_tiles(
                    tms=with_tile_size(tms, tile_size),
                    zoom=zoom,
                    out=str(local_dir),
                    geojson=footprints(list(batch)),
                    georeference=True,
                    max_concurrency=TILE_DOWNLOAD_CONCURRENCY,
                )
            )
            new = {n: path for n, path in chip_files(Path(chips_dir)).items() if n not in files}
            readable, empty = _readable(new)
            files |= readable
            blank |= empty
    require_tile_size(files, tile_size, tms)
    return files, blank


def _outside_imagery(tms: str, tile_size: int | None, tiles: list[mercantile.Tile]) -> set[str]:
    """Chip names of `tiles` the server answers with 204 or 404: tiles outside its imagery."""
    import aiohttp
    from geomltoolkits.downloader.tms import TileSource
    from geomltoolkits.geometry.crs import detect_scheme_from_url

    url = with_tile_size(tms, tile_size)
    source = TileSource(url, scheme=detect_scheme_from_url(url))
    gate = asyncio.Semaphore(20)

    async def status(session: aiohttp.ClientSession, tile: mercantile.Tile) -> int:
        try:
            async with gate, session.get(source.get_tile_url(tile)) as response:
                return response.status
        except (aiohttp.ClientError, TimeoutError):
            # A tile that doesn't answer isn't known to lie outside, so the build fails on it.
            return 0

    async def probe() -> list[int]:
        timeout = aiohttp.ClientTimeout(total=None, sock_connect=30, sock_read=60)
        async with aiohttp.ClientSession(timeout=timeout) as session:
            return await asyncio.gather(*(status(session, t) for t in tiles))

    return {
        chip_name(t)
        for t, code in zip(tiles, asyncio.run(probe()), strict=True)
        if code in (204, 404)
    }


def _readable(files: dict[str, Path]) -> tuple[dict[str, Path], set[str]]:
    """`files` without non-image and blank chips, which are deleted, and the blank chip names."""
    import rasterio

    kept, blank = {}, set()
    with rasterio.Env():
        for name, path in files.items():
            if name.endswith(".tif"):
                try:
                    with rasterio.open(path) as chip:
                        usable = chip.crs is not None
                        empty = usable and is_blank(chip)
                except rasterio.errors.RasterioIOError:
                    # A tile server can answer 200 with an error page; that tile counts as failed.
                    usable = False
                if not usable:
                    logger.warning(
                        "Tile %s is not a georeferenced image; it counts as failed", name
                    )
                    path.unlink()
                    continue
                if empty:
                    blank.add(name)
                    path.unlink()
                    path.with_name(f"{name}.aux.xml").unlink(missing_ok=True)
                    continue
            kept[name] = path
    return {n: p for n, p in kept.items() if n.removesuffix(".aux.xml") not in blank}, blank

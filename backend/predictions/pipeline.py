"""Map request pipeline; Django-free, as the download step runs without the backend's settings."""

import asyncio
import importlib
import logging
import tempfile
from pathlib import Path
from typing import Annotated, Any
from urllib.parse import urlsplit

import yaml
from fair.client import _MODEL_IMAGE_DOCKER_SETTINGS, FairClient
from upath import UPath
from zenml import pipeline, step

from shared.chips import (
    DOWNLOAD_STEP,
    blank_chips,
    chip_files,
    chips_every_input_has,
    require_tile_size,
    upload_chips,
    with_tile_size,
)

logger = logging.getLogger(__name__)


def whole_tile_count(geometry: dict, zoom: int) -> int:
    from geomltoolkits.geometry.tiles import get_tiles

    return len(get_tiles(zoom=zoom, geojson=geometry, within=True))


def stage_input_tiles(
    imagery: dict[str, str],
    zoom: int,
    tile_size: int | None,
    geometry: dict,
    prefixes: dict[str, str],
) -> dict[str, str]:
    """Download each input's tiles and stage the tiles that no input has blank or missing."""
    tile_count = whole_tile_count(geometry, zoom)
    with tempfile.TemporaryDirectory(prefix="fair-predict-") as tmp:
        downloads = {
            name: _download_input_tiles(
                url, zoom, tile_size, geometry, tile_count, Path(tmp) / name
            )
            for name, url in imagery.items()
        }
        shared = chips_every_input_has(downloads, "The map request")
        for name, files in downloads.items():
            shared -= blank_chips(files, shared, f"The map request, input {name}")
        if not shared:
            raise RuntimeError(
                f"Map request: no tile has imagery for every input {sorted(imagery)}"
            )
        staged = {name: UPath(prefix) for name, prefix in prefixes.items()}
        for name, files in downloads.items():
            upload_chips(files, shared, staged[name])
    logger.info("Staged %d tiles per input", len(shared))
    return {name: str(prefix) for name, prefix in staged.items()}


def _download_input_tiles(
    url: str, zoom: int, tile_size: int | None, geometry: dict, tile_count: int, local_dir: Path
) -> dict[str, Path]:
    from geomltoolkits.downloader.tms import download_tiles

    local_chips = asyncio.run(
        download_tiles(
            tms=with_tile_size(url, tile_size),
            zoom=zoom,
            out=str(local_dir),
            geojson=geometry,
            within=True,
            georeference=True,
            is_tilejson=urlsplit(url).path.endswith("tilejson.json"),
            # Edge tiles may miss the imagery; a run with no tile at all must stop.
            max_failures=tile_count - 1,
        )
    )
    files = chip_files(Path(local_chips))
    require_tile_size(files, tile_size, url)
    return files


@step(name=DOWNLOAD_STEP)
def download_input_tiles(
    imagery: dict[str, str],
    zoom: int,
    tile_size: int | None,
    geometry: dict,
    prefixes: dict[str, str],
) -> Annotated[dict[str, str], "input_images"]:
    return stage_input_tiles(imagery, zoom, tile_size, geometry, prefixes)


@pipeline
def predict_with_download(
    step_module: str,
    run_params: dict[str, Any],
    imagery: dict[str, str],
    zoom: int,
    tile_size: int | None,
    geometry: dict,
    prefixes: dict[str, str],
) -> None:
    chips = download_input_tiles(
        imagery=imagery, zoom=zoom, tile_size=tile_size, geometry=geometry, prefixes=prefixes
    )
    importlib.import_module(step_module).run_inference(input_images=chips, **run_params)


def submit_map_request(
    client: FairClient,
    *,
    model_id: str,
    imagery: dict[str, str],
    zoom: int,
    tile_size: int | None,
    geometry: dict,
    params: dict[str, Any],
    prefixes: dict[str, str],
    backend_image: str,
) -> str:
    """Submit the map request pipeline on fair-py-ops' inference config; returns the run id."""
    # fair-py-ops builds the model's inference config but only submits runs on staged chips.
    step_module, config_path = client._prepare_inference_pipeline(
        local_model_id=model_id, input_images=prefixes, params=params
    )
    config = yaml.safe_load(config_path.read_text())
    run_params = config.pop("parameters")
    del run_params["input_images"]
    config.setdefault("steps", {})[DOWNLOAD_STEP] = {
        "settings": {"docker": {"parent_image": backend_image, "skip_build": True}}
    }
    config_path.write_text(yaml.dump(config, sort_keys=False))
    run = predict_with_download.with_options(
        config_path=str(config_path),
        enable_cache=False,
        settings={"docker": _MODEL_IMAGE_DOCKER_SETTINGS, "orchestrator": {"synchronous": False}},
    )(
        step_module=step_module.__name__,
        run_params=run_params,
        imagery=imagery,
        zoom=zoom,
        tile_size=tile_size,
        geometry=geometry,
        prefixes=prefixes,
    )
    if run is None:
        raise RuntimeError("The map request pipeline returned no run")
    return str(run.id)

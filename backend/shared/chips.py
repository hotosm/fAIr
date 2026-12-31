import logging
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, urlsplit, urlunsplit

from upath import UPath

DOWNLOAD_STEP = "download_input_tiles"
# Imagery servers fill places without imagery with nodata, black or white.
BLANK_DARK, BLANK_LIGHT, BLANK_SHARE = 8, 247, 0.99

logger = logging.getLogger(__name__)

UPLOAD_WORKERS = 8


def chip_files(directory: Path) -> dict[str, Path]:
    """Each file under `directory` by its path within it."""
    return {
        str(path.relative_to(directory)): path for path in directory.rglob("*") if path.is_file()
    }


def chips_every_input_has(downloads: dict[str, dict[str, Path]], context: str) -> set[str]:
    """Chip files present in the download of every input; the files an input drops are logged."""
    shared = set.intersection(*(set(files) for files in downloads.values()))
    for name, files in downloads.items():
        if dropped := len(files) - len(shared):
            logger.warning(
                "%s: %d %s files dropped, missing in another input", context, dropped, name
            )
    return shared


def is_blank(chip: Any) -> bool:
    """True when nearly all of a chip is masked or, if 8-bit, near black or near white."""
    import numpy as np

    empty = chip.dataset_mask() == 0
    if chip.colorinterp[0].name == "palette":
        palette = np.zeros((256, 3), dtype="uint8")
        for index, rgba in chip.colormap(1).items():
            palette[index] = rgba[:3]
        colour = np.moveaxis(palette[chip.read(1)], -1, 0)
    else:
        bands = [i for i, c in enumerate(chip.colorinterp, 1) if c.name != "alpha"]
        colour = chip.read(bands[:3]) if chip.dtypes[0] == "uint8" else None
    if colour is not None:
        empty |= (colour <= BLANK_DARK).all(axis=0) | (colour >= BLANK_LIGHT).all(axis=0)
    return bool(empty.mean() >= BLANK_SHARE)


def blank_chips(files: dict[str, Path], names: set[str], context: str) -> set[str]:
    """Files in `names`, sidecars included, of the chips that `is_blank` finds."""
    import rasterio

    blank = set()
    for name in names:
        if name.endswith(".tif"):
            with rasterio.open(files[name]) as chip:
                if is_blank(chip):
                    blank.add(name)
    if blank:
        logger.info("%s: %d blank chips dropped", context, len(blank))
    return {name for name in names if name.removesuffix(".aux.xml") in blank}


def upload_chips(files: dict[str, Path], names: set[str], prefix: UPath) -> None:
    def upload(name: str) -> None:
        (prefix / name).write_bytes(files[name].read_bytes())

    with ThreadPoolExecutor(max_workers=UPLOAD_WORKERS) as pool:
        list(pool.map(upload, names))


def with_tile_size(url: str, tile_size: int | None) -> str:
    """Return `url` with `tilesize` added to its query; unchanged when `tile_size` is None."""
    if tile_size is None:
        return url
    parts = urlsplit(url)
    if "tilesize" in parse_qs(parts.query):
        raise ValueError(f"Imagery URL already sets tilesize; give tile_size instead: {url}")
    query = f"{parts.query}&tilesize={tile_size}" if parts.query else f"tilesize={tile_size}"
    return urlunsplit(parts._replace(query=query))


def require_tile_size(files: dict[str, Path], tile_size: int | None, url: str) -> None:
    """Raise if a downloaded chip is not `tile_size` px square; any size passes when it is None."""
    if tile_size is None:
        return
    import rasterio
    from fair.bundle import index_chips

    for name, chip in index_chips(files.values()).items():
        with rasterio.open(chip) as src:
            if (src.width, src.height) != (tile_size, tile_size):
                raise RuntimeError(
                    f"Chip {name} is {src.width}x{src.height} px, not {tile_size}x{tile_size}; "
                    f"the tile server may not support tilesize: {url}"
                )

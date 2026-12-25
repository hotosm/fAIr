import logging
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.parse import parse_qs, urlsplit, urlunsplit

from upath import UPath

DOWNLOAD_STEP = "download_input_tiles"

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

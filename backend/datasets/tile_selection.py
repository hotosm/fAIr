import math
import random
from typing import Any

import mercantile
import shapely
from shapely.geometry import shape
from shapely.geometry.base import BaseGeometry

DEFAULT_NEIGHBOUR_RINGS = 1
DEFAULT_NEGATIVE_SAMPLE_PERCENT = 10
# Degrees, about 11 cm: rounding to 6 decimals moves an area drawn along tile edges by less.
EDGE_TOLERANCE = 1e-6


def area_tiles(area: BaseGeometry, zoom: int) -> set[mercantile.Tile]:
    """Every tile at `zoom` that shares some of its area with `area`, listed part by part."""
    found: set[mercantile.Tile] = set()
    for part in shapely.get_parts(area):
        west, south, east, north = part.bounds
        tiles = list(mercantile.tiles(west, south, east, north, zooms=zoom, truncate=True))
        boxes = _boxes(tiles)
        inside = shapely.intersects(boxes, part) & ~shapely.touches(boxes, part)
        found |= {t for t, hit in zip(tiles, inside, strict=True) if hit}
    return found


def tiles_inside(tiles: set[mercantile.Tile], area: BaseGeometry) -> set[mercantile.Tile]:
    """The `tiles` that lie fully inside `area`."""
    ordered = sorted(tiles)
    shapely.prepare(area)
    boxes = shapely.buffer(_boxes(ordered), -EDGE_TOLERANCE, join_style="mitre")
    inside = shapely.covers(area, boxes)
    return {t for t, hit in zip(ordered, inside, strict=True) if hit}


def tiles_area(tiles: set[mercantile.Tile]) -> dict[str, Any]:
    """The area `tiles` cover, as GeoJSON."""
    return shapely.coverage_union_all(_boxes(sorted(tiles))).__geo_interface__


def select_tiles(
    candidates: set[mercantile.Tile],
    labels: list[dict[str, Any]],
    rings: int,
    negative_sample_percent: int,
    seed: str,
) -> tuple[set[mercantile.Tile], set[mercantile.Tile], set[mercantile.Tile]]:
    """Label tiles, the `rings` around them, and a seeded sample sized as a percent of both."""
    ordered = sorted(candidates)
    tree = shapely.STRtree(_boxes(ordered))
    geometries = [shape(feature["geometry"]) for feature in labels]
    _, hits = tree.query(geometries, predicate="intersects") if geometries else ((), ())
    labelled = {ordered[i] for i in hits}
    by_xy = {(t.x, t.y): t for t in candidates}
    ring = {
        by_xy[(t.x + dx, t.y + dy)]
        for t in labelled
        for dx in range(-rings, rings + 1)
        for dy in range(-rings, rings + 1)
        if (t.x + dx, t.y + dy) in by_xy
    } - labelled
    rest = sorted(candidates - labelled - ring)
    if negative_sample_percent == 100:
        count = len(rest)
    else:
        count = min(
            len(rest), math.ceil((len(labelled) + len(ring)) * negative_sample_percent / 100)
        )
    return labelled, ring, set(random.Random(seed).sample(rest, count))


def chip_name(tile: mercantile.Tile) -> str:
    """The file name geomltoolkits gives a downloaded tile."""
    return f"OAM-{tile.x}-{tile.y}-{tile.z}.tif"


def footprints(tiles: list[mercantile.Tile]) -> dict[str, Any]:
    """Each tile's footprint shrunk by a tenth, so the downloader picks it and no neighbour."""
    features = []
    for tile in tiles:
        west, south, east, north = mercantile.bounds(tile)
        dx, dy = (east - west) / 10, (north - south) / 10
        geometry = shapely.box(west + dx, south + dy, east - dx, north - dy)
        features.append(
            {"type": "Feature", "properties": {}, "geometry": geometry.__geo_interface__}
        )
    return {"type": "FeatureCollection", "features": features}


def _boxes(tiles: list[mercantile.Tile]) -> Any:
    return shapely.box(*zip(*(mercantile.bounds(t) for t in tiles), strict=True))

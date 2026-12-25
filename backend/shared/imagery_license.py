"""Nothing goes public until its imagery has a license, from the HOT imagery catalog or stated."""

import re

import httpx
import pystac
from fair.stac.inputs import HOT_IMAGERY_STAC_URL, imagery_item_href, input_imagery_title
from rest_framework import serializers, status

from shared.exceptions import FairBaseError, ValidationException

PUBLISH_LICENSES = ["CC-BY-4.0", "CC-BY-SA-4.0", "CC-BY-NC-4.0", "ODbL-1.0", "CC0-1.0"]

_RASTER_URL = "https://api.imagery.hotosm.org/raster"
_MOSAIC_TILES = re.compile(r"https://(?:api|tiles)\.imagery\.hotosm\.org/raster/searches/(\w+)/")
# Older tile links name the image file, which has another id than its catalog item.
_FILE_TILES = re.compile(r"([0-9a-f-]{24,36})(?:/\{z\}|\.tif)")
_OPENAERIALMAP = "openaerialmap"
_MAX_IMAGES_IN_AREA = 500
_TIMEOUT_S = 5


class ImageryCatalogUnavailableError(FairBaseError):
    default_message = (
        "The imagery catalog didn't answer, so the imagery license is not known yet. Try again."
    )
    status_code = status.HTTP_503_SERVICE_UNAVAILABLE
    error_code = "IMAGERY_CATALOG_UNAVAILABLE"


class ImageryLicenseSerializer(serializers.Serializer):
    imagery_license = serializers.ChoiceField(
        choices=PUBLISH_LICENSES,
        required=False,
        help_text=(
            "SPDX id of the license of the imagery. Needed when the HOT imagery catalog "
            "(OpenAerialMap) has no license for it, and not used otherwise."
        ),
    )


def _search(query: dict) -> list[dict]:
    response = httpx.post(f"{HOT_IMAGERY_STAC_URL}/search", json=query, timeout=_TIMEOUT_S)
    response.raise_for_status()
    return response.json()["features"]


def _catalog_images(url: str, bbox: list[float]) -> list[dict]:
    if href := imagery_item_href(url):
        response = httpx.get(href, timeout=_TIMEOUT_S)
        if response.status_code == httpx.codes.NOT_FOUND:
            return []
        response.raise_for_status()
        return [response.json()]
    if mosaic := _MOSAIC_TILES.match(url):
        response = httpx.get(f"{_RASTER_URL}/searches/{mosaic[1]}/info", timeout=_TIMEOUT_S)
        if response.status_code == httpx.codes.NOT_FOUND:
            return []
        response.raise_for_status()
        ids = response.json()["search"]["search"].get("ids") or []
        images = _search({"ids": ids, "limit": len(ids)}) if ids else []
        return images if len(images) == len(ids) else []
    if file := _FILE_TILES.search(url):
        nearby = _search(
            {"collections": [_OPENAERIALMAP], "bbox": bbox, "limit": _MAX_IMAGES_IN_AREA}
        )
        name = f"{file[1]}.tif"
        return [i for i in nearby if name in i["assets"].get("visual", {}).get("href", "")]
    return []


def _collection_has_license(collection: str) -> bool:
    # OpenAerialMap mixes licenses; the other collections have one for all their images.
    if collection == _OPENAERIALMAP:
        return False
    url = f"{HOT_IMAGERY_STAC_URL}/collections/{collection}"
    response = httpx.get(url, timeout=_TIMEOUT_S)
    response.raise_for_status()
    return bool(response.json().get("license"))


def _catalog_knows_license(url: str, bbox: list[float]) -> bool:
    try:
        images = _catalog_images(url, bbox)
        unlicensed = {i["collection"] for i in images if not i["properties"].get("license")}
        return bool(images) and all(map(_collection_has_license, sorted(unlicensed)))
    except httpx.HTTPError as exc:
        raise ImageryCatalogUnavailableError from exc


def require_imagery_license(
    item: pystac.Item, rel: str, imagery: dict[str, str], stated: str | None
) -> bool:
    """Save `stated` on the item's links to imagery without a license; True when a link changed."""
    changed = False
    for input_name, url in imagery.items():
        link = next((link for link in item.get_links(rel) if link.target == url), None)
        if link and link.extra_fields.get("license") and not stated:
            continue
        if _catalog_knows_license(url, item.bbox or []):
            continue
        if not stated:
            raise ValidationException(
                "The license of the imagery is not known. State it in imagery_license."
            )
        if link is None:
            link = pystac.Link(rel=rel, target=url, title=input_imagery_title(input_name))
            item.add_link(link)
        link.extra_fields["license"] = stated
        changed = True
    return changed

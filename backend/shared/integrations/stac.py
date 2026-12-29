"""STAC catalog access for the fAIr backend.

Wraps fair-py-ops' backend Protocol with a shared Django cache layer and
helpers used by the API serializers and pin/unpin actions. Property and asset
mutations read-modify-write the item (``get_item`` then ``publish_item``/PUT) because the
STAC API does not accept HTTP PATCH; ``set_item_property`` is the single-key
convenience wrapper.
"""

import tempfile
from collections.abc import Sequence
from concurrent.futures import ThreadPoolExecutor

import httpx
import pystac
from django.conf import settings
from django.core.cache import cache
from fair.stac.constants import (
    BASE_MODELS_COLLECTION,
    DATASETS_COLLECTION,
    LOCAL_MODELS_COLLECTION,
    PREDICTIONS_COLLECTION,
)

from .zenml import get_master_client

__all__ = [
    "BASE_MODELS_COLLECTION",
    "DATASETS_COLLECTION",
    "FAIR_CATEGORY_PROPERTY",
    "FAIR_PINNED_PROPERTY",
    "FAIR_PREVIEW_PROPERTY",
    "LOCAL_MODELS_COLLECTION",
    "PREDICTIONS_COLLECTION",
    "add_stac_extensions",
    "apply_item_patch",
    "bulk_get_cached_items",
    "delete_item",
    "get_active_local_model_item",
    "get_base_model",
    "get_cached_item",
    "get_dataset",
    "get_local_model",
    "invalidate_stac_cache",
    "item_exists",
    "item_href",
    "item_ids_with_keywords",
    "item_keywords",
    "list_base_models",
    "list_datasets",
    "list_local_models",
    "list_predictions",
    "mirror_and_relink_assets",
    "patch_item",
    "publish_item",
    "serialize_item",
    "set_item_property",
]

# Assets whose bytes we mirror into our own bucket so the public STAC item can
# link to a stable, presign-backed download instead of the internal store.
DOWNLOADABLE_STAC_ASSETS = ("model", "checkpoint", "training-metrics", "download")
_ASSET_MIRROR_TIMEOUT_S = 900
_KEYWORD_SEARCH_LIMIT = 1000
_KEYWORD_SEARCH_TIMEOUT_S = 10

FAIR_PINNED_PROPERTY = "fair:pinned"
FAIR_PREVIEW_PROPERTY = "fair:preview"
FAIR_CATEGORY_PROPERTY = "fair:category"

_CACHE_TTL_SECONDS = settings.STAC_CACHE_TTL
_BULK_FETCH_MAX_WORKERS = settings.STAC_BULK_FETCH_WORKERS


def _backend():
    return get_master_client()._get_backend()


def get_base_model(item_id: str) -> pystac.Item:
    return _backend().get_item(BASE_MODELS_COLLECTION, item_id)


def get_dataset(item_id: str) -> pystac.Item:
    return _backend().get_item(DATASETS_COLLECTION, item_id)


def get_local_model(item_id: str) -> pystac.Item:
    return _backend().get_item(LOCAL_MODELS_COLLECTION, item_id)


def get_item(collection_id: str, item_id: str) -> pystac.Item:
    """The full pystac Item, unlike the serialized facet `get_cached_item` returns."""
    return _backend().get_item(collection_id, item_id)


def list_base_models(*, limit: int | None = None) -> list[pystac.Item]:
    return _backend().list_items(BASE_MODELS_COLLECTION, limit=limit)


def list_datasets(*, limit: int | None = None) -> list[pystac.Item]:
    return _backend().list_items(DATASETS_COLLECTION, limit=limit)


def list_local_models(*, limit: int | None = None) -> list[pystac.Item]:
    return _backend().list_items(LOCAL_MODELS_COLLECTION, limit=limit)


def list_predictions(*, limit: int | None = None) -> list[pystac.Item]:
    return _backend().list_items(PREDICTIONS_COLLECTION, limit=limit)


def item_exists(collection_id: str, item_id: str) -> bool:
    return _backend().item_exists(collection_id, item_id)


def _search_items(collection_id: str, body: dict) -> list[dict]:
    response = httpx.post(
        f"{settings.FAIR_STAC_API_URL.rstrip('/')}/search",
        json={"collections": [collection_id], "limit": _KEYWORD_SEARCH_LIMIT, **body},
        timeout=_KEYWORD_SEARCH_TIMEOUT_S,
    )
    response.raise_for_status()
    return response.json()["features"]


def item_ids_with_keywords(collection_id: str, keywords: list[str]) -> list[str]:
    """Ids of the collection's items that carry every keyword."""
    features = _search_items(
        collection_id,
        {
            "filter-lang": "cql2-json",
            "filter": {"op": "a_contains", "args": [{"property": "keywords"}, keywords]},
            "fields": {"include": ["id"], "exclude": ["geometry", "assets", "links", "properties"]},
        },
    )
    return [feature["id"] for feature in features]


def item_keywords(collection_id: str) -> dict[str, list[str]]:
    """The keywords of the collection's items, by item id."""
    features = _search_items(
        collection_id,
        {
            "fields": {
                "include": ["id", "properties.keywords"],
                "exclude": ["geometry", "assets", "links"],
            }
        },
    )
    return {feature["id"]: feature["properties"].get("keywords") or [] for feature in features}


def item_href(collection_id: str, item_id: str) -> str:
    return _backend().item_href(collection_id, item_id)


def publish_item(collection_id: str, item: pystac.Item) -> None:
    _backend().publish_item(collection_id, item)
    invalidate_stac_cache(collection_id, item.id)


def delete_item(collection_id: str, item_id: str) -> None:
    _backend().delete_item(collection_id, item_id)
    invalidate_stac_cache(collection_id, item_id)


def _public_links(links: list[dict]) -> list[dict]:
    # Internal STAC-host links are dead publicly.
    internal = settings.FAIR_STAC_API_URL
    public = settings.FAIR_STAC_PUBLIC_URL
    result = []
    for link in links:
        href = str(link.get("href", ""))
        if not href.startswith(internal):
            result.append(link)
        elif public:
            result.append({**link, "href": public + href[len(internal) :]})
    return result


def serialize_item(item: pystac.Item) -> dict:
    """JSON-safe extract of the STAC fields the API exposes.

    Narrow on purpose: cards/detail need description, datetime, geometry,
    assets, properties, links. Anything else stays inside the raw STAC item
    and is not surfaced through the backend.
    """
    raw = item.to_dict(include_self_link=False, transform_hrefs=False)
    properties = raw.get("properties") or {}
    return {
        "description": properties.get("description"),
        "datetime": properties.get("datetime"),
        "geometry": raw.get("geometry"),
        "assets": raw.get("assets") or {},
        "properties": properties,
        "links": _public_links(raw.get("links") or []),
    }


def _cache_key(collection_id: str, item_id: str) -> str:
    return f"stac:{collection_id}:{item_id}"


def get_cached_item(collection_id: str, item_id: str) -> dict:
    """Fetch a STAC item through the shared cache. Raises on STAC error."""
    key = _cache_key(collection_id, item_id)
    hit = cache.get(key)
    if hit is not None:
        return hit
    payload = serialize_item(_backend().get_item(collection_id, item_id))
    cache.set(key, payload, _CACHE_TTL_SECONDS)
    return payload


def bulk_get_cached_items(
    pairs: list[tuple[str, str]],
) -> dict[tuple[str, str], dict]:
    """Fetch a page of items in parallel, skipping cached ones; raises if any fetch fails."""
    if not pairs:
        return {}

    keys = [_cache_key(c, i) for c, i in pairs]
    cached = cache.get_many(keys)
    result: dict[tuple[str, str], dict] = {}
    misses: list[tuple[str, str]] = []
    for (collection_id, item_id), key in zip(pairs, keys, strict=True):
        if key in cached:
            result[(collection_id, item_id)] = cached[key]
        else:
            misses.append((collection_id, item_id))

    if misses:
        with ThreadPoolExecutor(max_workers=min(_BULK_FETCH_MAX_WORKERS, len(misses))) as pool:
            fetched = list(pool.map(lambda p: (p, serialize_item(_backend().get_item(*p))), misses))
        to_set = {_cache_key(c, i): payload for (c, i), payload in fetched}
        cache.set_many(to_set, _CACHE_TTL_SECONDS)
        for (collection_id, item_id), payload in fetched:
            result[(collection_id, item_id)] = payload

    return result


def invalidate_stac_cache(collection_id: str, item_id: str) -> None:
    cache.delete(_cache_key(collection_id, item_id))


def get_active_local_model_item(model_name: str) -> pystac.Item | None:
    # Items are keyed by version UUID, so finding a model by mlm:name scans the collection.
    for item in _backend().list_items(LOCAL_MODELS_COLLECTION):
        if item.properties.get("mlm:name") != model_name:
            continue
        if item.properties.get("deprecated"):
            continue
        return item
    return None


def add_stac_extensions(item: pystac.Item, stac_extensions: Sequence[str]) -> None:
    item.stac_extensions.extend(url for url in stac_extensions if url not in item.stac_extensions)


def apply_item_patch(
    item: pystac.Item,
    properties: dict,
    *,
    assets: dict[str, dict] | None = None,
    stac_extensions: Sequence[str] = (),
) -> None:
    """Shallow-merge `properties` and each asset's fields onto `item`; an asset not yet on the
    item is added and must carry an `href`."""
    item.properties.update(properties)
    for key, fields in (assets or {}).items():
        existing = item.assets.get(key)
        merged = {**(existing.to_dict() if existing else {}), **fields}
        if not isinstance(merged.get("href"), str):
            raise ValueError(f"Asset '{key}' needs a string href.")
        item.add_asset(key, pystac.Asset.from_dict(merged))
    add_stac_extensions(item, stac_extensions)


def set_item_property(collection_id: str, item_id: str, key: str, value: object) -> dict:
    # Single-key convenience wrapper over the read-modify-write below.
    return patch_item(collection_id, item_id, {key: value})


def patch_item(
    collection_id: str,
    item_id: str,
    properties: dict,
    *,
    assets: dict[str, dict] | None = None,
    stac_extensions: Sequence[str] = (),
) -> dict:
    # Read-modify-write: the STAC API rejects PATCH, so merge onto the current
    # item and PUT it back via publish_item. Refreshes the cache.
    backend = _backend()
    item = backend.get_item(collection_id, item_id)
    apply_item_patch(item, properties, assets=assets, stac_extensions=stac_extensions)
    published = backend.publish_item(collection_id, item)
    payload = serialize_item(published)
    cache.set(_cache_key(collection_id, item_id), payload, _CACHE_TTL_SECONDS)
    return payload


def _stream_href_to_bucket(source_href: str, prefix: str) -> None:
    # Copy the object at `source_href` (readable internal store URL) into our
    # bucket under `prefix`, preserving its filename. Streams via a temp file so
    # large weights never sit in memory.
    filename = source_href.rsplit("/", 1)[-1].split("?", 1)[0] or "asset"
    key = f"{prefix}{filename}"
    with (
        httpx.stream(
            "GET", source_href, timeout=_ASSET_MIRROR_TIMEOUT_S, follow_redirects=True
        ) as response,
        tempfile.NamedTemporaryFile() as tmp,
    ):
        response.raise_for_status()
        for chunk in response.iter_bytes(chunk_size=1 << 20):
            tmp.write(chunk)
        tmp.flush()
        settings.S3_CLIENT.upload_file(tmp.name, settings.BUCKET_NAME, key)


def mirror_and_relink_assets(collection_id: str, item_id: str) -> None:
    """Mirror an item's downloadable assets into our bucket and repoint their
    hrefs at the presign-redirect endpoint, so public STAC links stay
    downloadable while the objects stay private. Idempotent."""
    from shared.storage import StoragePaths

    backend = _backend()
    item = backend.get_item(collection_id, item_id)
    base = settings.API_BASE_URL.rstrip("/")
    changed = False
    for name in DOWNLOADABLE_STAC_ASSETS:
        asset = item.assets.get(name)
        if asset is None or not asset.href:
            continue
        if "/stac-assets/" in asset.href or "/artifacts/" in asset.href:
            continue
        prefix = StoragePaths.stac_download_prefix(collection_id, item_id, name)
        _stream_href_to_bucket(asset.href, prefix)
        asset.href = f"{base}/stac-assets/{collection_id}/{item_id}/{name}/"
        changed = True
    if changed:
        backend.publish_item(collection_id, item)
        invalidate_stac_cache(collection_id, item_id)

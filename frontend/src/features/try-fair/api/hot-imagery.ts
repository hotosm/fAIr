import bbox from "@turf/bbox";
import axios from "axios";
import { BBOX } from "@/types";
import {
  ImageryFootprint,
  imageryMask,
  traceFootprint,
} from "@/features/try-fair/utils/imagery-footprint";
import {
  HOT_IMAGERY_COLLECTION_ID,
  HOT_IMAGERY_RASTER_API_URL,
  HOT_IMAGERY_STAC_API_URL,
  NOMINATIM_API_URL,
} from "@/config";

// ── Types ─────────────────────────────────────────────────────────────────────

/** A lean, UI-friendly view of an OpenAerialMap imagery item. */
export type OAMImageryItem = {
  id: string;
  bbox: BBOX;
  geometry: GeoJSON.Geometry;
  title: string;
  provider: string;
  /** Ground sample distance in meters, e.g. 0.02 for 2 cm. */
  gsd: number | null;
  /** Acquisition date (ISO string). */
  acquiredAt: string | null;
  license: string | null;
  platform: string | null;
  thumbnailUrl: string | null;
  /** Name of the renderable asset on the raster API (usually "visual"). */
  assetName: string;
  collection: string;
  /** The disaster the image was taken for, when the catalog names it (NOAA's `event`). */
  event?: string;
  /** Whether a disaster image was taken before or after the event (Vantor's `phase`). */
  phase?: ImageryPhase;
  /** The provider's acquisition id (Maxar's and Vantor's `catalog_id`). */
  catalogId?: string;
};

export type ImageryPhase = "pre" | "post";

export type GeocodeResult = {
  displayName: string;
  bbox: BBOX;
  center: [number, number];
};

export type StacImageryFeature = {
  id: string;
  collection: string;
  bbox: BBOX;
  type: "Feature";
  geometry: GeoJSON.Geometry;
  assets: Record<string, { href: string } | undefined>;
  properties: {
    title?: string;
    gsd?: number;
    license?: string;
    created?: string;
    datetime?: string;
    start_datetime?: string;
    end_datetime?: string;
    providers?: Array<{ name: string }>;
    "oam:platform_type"?: string;
    "oam:producer_name"?: string;
    event?: string;
    phase?: string;
    catalog_id?: string;
  };
};

type StacSearchResponse = {
  type: "FeatureCollection";
  features: StacImageryFeature[];
};

// The HOT imagery catalog also holds an elevation model, so only these collections are imagery.
export const IMAGERY_COLLECTIONS: Record<string, string> = {
  [HOT_IMAGERY_COLLECTION_ID]: "OpenAerialMap",
  "maxar-opendata": "Maxar",
  "vantor-opendata": "Vantor",
  "planet-opendata": "Planet",
  "noaa-emergency-response": "NOAA",
};

export const toImageryItem = (feature: StacImageryFeature): OAMImageryItem => {
  const { properties, assets } = feature;
  // NOAA emergency imagery has a single "cog" asset and no "visual" one.
  const assetName = assets.visual
    ? "visual"
    : assets.cog
      ? "cog"
      : (Object.keys(assets)[0] ?? "visual");
  return {
    id: feature.id,
    // A catalog bbox can be invalid (south above north), which /search rejects with a 400.
    bbox: bbox(feature.geometry) as BBOX,
    geometry: feature.geometry,
    title: properties.title ?? "Untitled Image",
    provider:
      properties["oam:producer_name"] ??
      properties.providers?.[0]?.name ??
      "Unknown",
    gsd: properties.gsd ?? null,
    acquiredAt:
      properties.datetime ??
      properties.start_datetime ??
      properties.end_datetime ??
      properties.created ??
      null,
    license: properties.license ?? null,
    platform: properties["oam:platform_type"] ?? null,
    // Maxar and NOAA items have no thumbnail asset.
    thumbnailUrl:
      assets.thumbnail?.href ??
      getImageryPreviewUrl(feature.id, assetName, feature.collection),
    assetName,
    collection: feature.collection,
    ...(properties.event ? { event: properties.event } : {}),
    ...(properties.phase === "pre" || properties.phase === "post"
      ? { phase: properties.phase }
      : {}),
    ...(properties.catalog_id ? { catalogId: properties.catalog_id } : {}),
  };
};

/** OpenAerialMap items keep their bare id so existing shared links still work. */
export const imageryItemKey = ({
  id,
  collection,
}: Pick<OAMImageryItem, "id" | "collection">): string =>
  collection === HOT_IMAGERY_COLLECTION_ID ? id : `${collection}/${id}`;

export const parseImageryItemKey = (
  key: string,
): { id: string; collection: string } => {
  const separator = key.indexOf("/");
  return separator === -1
    ? { id: key, collection: HOT_IMAGERY_COLLECTION_ID }
    : { id: key.slice(separator + 1), collection: key.slice(0, separator) };
};

// ── URL builders ──────────────────────────────────────────────────────────────

/**
 * XYZ tile URL template that renders an OpenAerialMap item through the raster
 * (titiler) API — the same scheme imagery.hotosm.org uses. The item id and
 * asset name come straight from the footprint PMTiles feature.
 */
export const getImageryTileUrl = (
  itemId: string,
  assetName: string = "visual",
  collection: string = HOT_IMAGERY_COLLECTION_ID,
): string =>
  // Note: no `@1x` scale suffix — this titiler rejects it with a 422
  // (it parses `{y}@1x` as the y coordinate). Plain {z}/{x}/{y} is correct.
  `${HOT_IMAGERY_RASTER_API_URL}/collections/${collection}/items/${itemId}/tiles/WebMercatorQuad/{z}/{x}/{y}?assets=${assetName}&tilesize=256&nodata=0`;

export const getImageryPreviewUrl = (
  itemId: string,
  assetName: string,
  collection: string,
): string =>
  `${HOT_IMAGERY_RASTER_API_URL}/collections/${encodeURIComponent(collection)}/items/${encodeURIComponent(itemId)}/preview.webp?assets=${encodeURIComponent(assetName)}&max_size=512&nodata=0`;

// A TileJSON lists its tiles on this host, which has no CDN in front of it.
const UNCACHED_RASTER_API_URL = "https://api.imagery.hotosm.org/raster/";

/** MapLibre `transformRequest`: HOT imagery goes through the CDN host, with nodata=0 for transparent borders. */
export const transformImageryRequest = (url: string): { url: string } => {
  if (!url.startsWith(UNCACHED_RASTER_API_URL)) return { url };
  const cached = `${HOT_IMAGERY_RASTER_API_URL}/${url.slice(UNCACHED_RASTER_API_URL.length)}`;
  if (new URL(cached).searchParams.has("nodata")) return { url: cached };
  return { url: `${cached}${cached.includes("?") ? "&" : "?"}nodata=0` };
};

export const getImageryPredictionTileUrl = (
  itemId: string,
  assetName: string = "visual",
  collection: string = HOT_IMAGERY_COLLECTION_ID,
): string =>
  `${HOT_IMAGERY_RASTER_API_URL}/collections/${collection}/items/${itemId}/tiles/WebMercatorQuad/{z}/{x}/{y}?assets=${assetName}&format=jpeg`;

/**
 * TileJSON URL for an OpenAerialMap item. Preferred when applying imagery to a
 * map: MapLibre reads its `bounds`/`minzoom`/`maxzoom`, so it only requests
 * tiles that exist — no 404 flood on tiles just outside the image footprint
 * (the bare XYZ template above is unbounded). `tilesize=256` matches the
 * default raster tile size.
 */
export const getImageryTileJSONUrl = (
  itemId: string,
  assetName: string = "visual",
  collection: string = HOT_IMAGERY_COLLECTION_ID,
): string =>
  `${HOT_IMAGERY_RASTER_API_URL}/collections/${collection}/items/${itemId}/WebMercatorQuad/tilejson.json?assets=${assetName}&tilesize=256`;

// ── API calls ─────────────────────────────────────────────────────────────────

/**
 * List the OpenAerialMap images intersecting a bounding box, via the HOT
 * imagery STAC catalog. Used to populate the "images within selected grid
 * square" panel once the user picks a density cell.
 */
export const searchImagery = async ({
  bbox,
  limit = 50,
  signal,
}: {
  bbox: BBOX;
  limit?: number;
  signal?: AbortSignal;
}): Promise<OAMImageryItem[]> => {
  const { data } = await axios.post<StacSearchResponse>(
    `${HOT_IMAGERY_STAC_API_URL}/search`,
    { collections: Object.keys(IMAGERY_COLLECTIONS), bbox, limit },
    { signal },
  );
  return data.features.map(toImageryItem);
};

/** Fetches one imagery item by its key (see `imageryItemKey`). */
export const getImageryItem = async (
  key: string,
  signal?: AbortSignal,
): Promise<OAMImageryItem> => {
  const { id, collection } = parseImageryItemKey(key);
  const { data } = await axios.get<StacImageryFeature>(
    `${HOT_IMAGERY_STAC_API_URL}/collections/${encodeURIComponent(collection)}/items/${encodeURIComponent(id)}`,
    { signal },
  );
  return toImageryItem(data);
};

// Long side of the render the outline is traced from.
const FOOTPRINT_RENDER_SIZE = 512;

/** Renders the item over its bbox in EPSG:4326 and outlines the imagery in it. */
export const getImageryFootprint = async (
  item: OAMImageryItem,
  signal?: AbortSignal,
): Promise<ImageryFootprint | null> => {
  const [west, south, east, north] = item.bbox;
  const ratio = (east - west) / (north - south);
  const width = Math.max(
    1,
    Math.round(FOOTPRINT_RENDER_SIZE * Math.min(1, ratio)),
  );
  const height = Math.max(
    1,
    Math.round(FOOTPRINT_RENDER_SIZE * Math.min(1, 1 / ratio)),
  );
  const { data } = await axios.get<Blob>(
    `${HOT_IMAGERY_RASTER_API_URL}/collections/${encodeURIComponent(item.collection)}/items/${encodeURIComponent(item.id)}/bbox/${west},${south},${east},${north}/${width}x${height}.png?assets=${item.assetName}&nodata=0`,
    // The map waits for the outline, so a slow render falls back to the bbox.
    { responseType: "blob", signal, timeout: 4_000 },
  );
  const context = new OffscreenCanvas(width, height).getContext("2d");
  if (!context) throw new Error("This browser can't read image pixels.");
  const bitmap = await createImageBitmap(data);
  context.drawImage(bitmap, 0, 0);
  bitmap.close();
  const { data: rgba } = context.getImageData(0, 0, width, height);
  return traceFootprint(
    imageryMask(rgba, width, height),
    width,
    height,
    item.bbox,
  );
};

/** A disaster event in a provider's own catalog, which HOT's collection links to with `derived_from`. */
export type ImageryEvent = { title: string; url: string; collection: string };

type StacLink = { rel: string; href: string; title?: string };

// Maxar events nest each acquisition in its own collection (30 requests for one event), so they are left out.
const EVENT_COLLECTIONS = ["vantor-opendata", "planet-opendata"];

export const getImageryEvents = async (): Promise<ImageryEvent[]> => {
  const lists = await Promise.all(
    EVENT_COLLECTIONS.map(async (collection) => {
      const { data } = await axios.get<{ links: StacLink[] }>(
        `${HOT_IMAGERY_STAC_API_URL}/collections/${collection}`,
      );
      const catalogUrl = data.links.find(
        (link) => link.rel === "derived_from",
      )?.href;
      if (!catalogUrl)
        throw new Error(`${collection} has no derived_from catalog.`);
      const { data: catalog } = await axios.get<{ links: StacLink[] }>(
        catalogUrl,
      );
      return catalog.links
        .filter((link) => link.rel === "child")
        .map((link) => {
          const url = new URL(link.href, catalogUrl).href;
          return {
            // Every Planet title opens with the same "Planet Crisis Response" and a dash.
            title: (link.title ?? url.split("/").slice(-2)[0]).replace(
              /^Planet Crisis Response\W+/,
              "",
            ),
            url,
            collection,
          };
        });
    }),
  );
  return lists.flat();
};

// Event catalogs may nest pre/post catalogs and collections; each item file is named by its HOT item id.
const eventItemIds = async (
  url: string,
  signal?: AbortSignal,
): Promise<string[]> => {
  const { data } = await axios.get<{ links: StacLink[] }>(url, { signal });
  const nested = await Promise.all(
    data.links
      .filter((link) => link.rel === "child")
      .map((link) => eventItemIds(new URL(link.href, url).href, signal)),
  );
  const ids = data.links
    .filter((link) => link.rel === "item")
    .map((link) => link.href.replace(/^.*\//, "").replace(/\.json$/, ""));
  // Some Vantor events list their items both at the top and under pre/post children.
  return [...new Set([...ids, ...nested.flat()])];
};

export const searchImageryByEvent = async (
  event: ImageryEvent,
  signal?: AbortSignal,
): Promise<OAMImageryItem[]> => {
  const ids = await eventItemIds(event.url, signal);
  // The STAC API rejects a search with limit 0.
  if (ids.length === 0) return [];
  const { data } = await axios.post<StacSearchResponse>(
    `${HOT_IMAGERY_STAC_API_URL}/search`,
    { collections: [event.collection], ids, limit: ids.length },
    { signal },
  );
  return data.features.map(toImageryItem);
};

/** Finds imagery whose title or id holds the query; a Maxar or Vantor item id holds its catalog id. */
export const searchImageryByTitle = async (
  query: string,
  limit = 20,
  signal?: AbortSignal,
): Promise<OAMImageryItem[]> => {
  const pattern = {
    op: "casei",
    args: [`%${query.replace(/[%_\\]/g, "\\$&")}%`],
  };
  const { data } = await axios.post<StacSearchResponse>(
    `${HOT_IMAGERY_STAC_API_URL}/search`,
    {
      collections: Object.keys(IMAGERY_COLLECTIONS),
      limit,
      "filter-lang": "cql2-json",
      filter: {
        op: "or",
        args: ["title", "id"].map((property) => ({
          op: "like",
          args: [{ op: "casei", args: [{ property }] }, pattern],
        })),
      },
    },
    { signal },
  );
  return data.features.map(toImageryItem);
};

type NominatimResult = {
  display_name: string;
  boundingbox: string[];
  lat: string;
  lon: string;
};

const toGeocodeResult = (r: NominatimResult): GeocodeResult => {
  const [south, north, west, east] = r.boundingbox.map(parseFloat);
  return {
    displayName: r.display_name,
    bbox: [west, south, east, north],
    center: [parseFloat(r.lon), parseFloat(r.lat)],
  };
};

export type CountryResult = {
  /** Best locality name, e.g. "Angra dos Reis"; falls back to country. */
  place: string;
  /** Country name, e.g. "Brazil". */
  country: string;
  /** ISO 3166-1 alpha-2 code, lower-cased (e.g. "br"); "" when unknown. */
  countryCode: string;
};

type NominatimAddress = {
  city?: string;
  town?: string;
  village?: string;
  municipality?: string;
  county?: string;
  state?: string;
  country?: string;
  country_code?: string;
};

/**
 * Reverse-geocode a coordinate via Nominatim to a place + country. The imagery's
 * tile URL carries no location, so this is derived from the imagery's center (or
 * any point inside its bounds). `zoom: 10` resolves a town/city while still
 * returning the country.
 */
export const reverseGeocodeCountry = async (
  lon: number,
  lat: number,
  signal?: AbortSignal,
): Promise<CountryResult | null> => {
  const { data } = await axios.get<{ address?: NominatimAddress }>(
    `${NOMINATIM_API_URL}/reverse`,
    {
      params: { format: "json", lat, lon, zoom: 10, addressdetails: 1 },
      signal,
    },
  );
  const a = data?.address;
  if (!a?.country) return null;
  const place =
    a.city ||
    a.town ||
    a.village ||
    a.municipality ||
    a.county ||
    a.state ||
    a.country;
  return {
    place,
    country: a.country,
    countryCode: (a.country_code ?? "").toLowerCase(),
  };
};

/**
 * Autocomplete suggestions for a location query (up to `limit`), each with a
 * bounding box for map.fitBounds. Powers the search box's suggestion dropdown.
 */
export const geocodeSuggestions = async (
  query: string,
  limit = 5,
  signal?: AbortSignal,
): Promise<GeocodeResult[]> => {
  const { data } = await axios.get<NominatimResult[]>(
    `${NOMINATIM_API_URL}/search`,
    {
      params: { format: "json", q: query, limit },
      signal,
    },
  );
  return (data ?? []).map(toGeocodeResult);
};

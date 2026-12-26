import type {
  LayerSpecification,
  StyleSpecification,
  SourceSpecification,
} from "maplibre-gl";
import type {
  CatalogEntry,
  CatalogKind,
} from "@/features/dataset-catalog/types";
import {
  extractTileJSONURL,
  OPENAERIALMAP_TILESERVER_URL_REGEX_PATTERN,
} from "@/utils";

const COLORS: Record<CatalogKind, string> = {
  training: "#d63f40",
  predictions: "#a243dc",
};

const OVERLAY_SOURCE_ID = "catalog-overlay";

/** OpenAerialMap tile links redirect without CORS headers, so browsers need its TileJSON. */
export const imagerySource = (url: string): SourceSpecification => ({
  type: "raster",
  tileSize: 256,
  ...(url.startsWith("pmtiles://")
    ? { url }
    : OPENAERIALMAP_TILESERVER_URL_REGEX_PATTERN.test(url)
      ? { url: extractTileJSONURL(url) }
      : { tiles: [url] }),
});

const overlaySource = (
  overlay: NonNullable<CatalogEntry["overlay"]>,
): SourceSpecification => ({
  type: "vector",
  url: `pmtiles://${overlay.url}`,
});

/** `tileLayer` names the layer inside vector tiles; GeoJSON has none. */
const overlayLayers = (
  kind: CatalogKind,
  scale = 1,
  tileLayer?: string,
): LayerSpecification[] => {
  const base = {
    source: OVERLAY_SOURCE_ID,
    ...(tileLayer && { "source-layer": tileLayer }),
  };
  const color = COLORS[kind];
  return [
    {
      ...base,
      id: "catalog-overlay-fill",
      type: "fill",
      filter: ["==", ["geometry-type"], "Polygon"],
      paint: { "fill-color": color, "fill-opacity": 0.3 },
    },
    {
      ...base,
      id: "catalog-overlay-line",
      type: "line",
      filter: ["!=", ["geometry-type"], "Point"],
      paint: { "line-color": color, "line-width": 1.5 * scale },
    },
    {
      ...base,
      id: "catalog-overlay-point",
      type: "circle",
      filter: ["==", ["geometry-type"], "Point"],
      paint: {
        "circle-color": color,
        "circle-opacity": 0.6,
        "circle-radius": 4 * scale,
        "circle-stroke-color": "#ffffff",
        "circle-stroke-width": 1.5 * scale,
      },
    },
  ];
};

export const previewStyle = (
  {
    kind,
    imageryUrl,
    overlay,
  }: Pick<CatalogEntry, "kind" | "imageryUrl" | "overlay">,
  scale: number,
): StyleSpecification => ({
  version: 8,
  sources: {
    ...(imageryUrl && { imagery: imagerySource(imageryUrl) }),
    ...(overlay && { [OVERLAY_SOURCE_ID]: overlaySource(overlay) }),
  },
  layers: [
    {
      id: "background",
      type: "background",
      paint: { "background-color": "#f0efef" },
    },
    ...(imageryUrl
      ? [{ id: "imagery", type: "raster", source: "imagery" } as const]
      : []),
    ...(overlay ? overlayLayers(kind, scale, overlay.layer) : []),
  ],
});

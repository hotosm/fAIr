import bbox from "@turf/bbox";
import { addProtocol, Map } from "maplibre-gl";
import { PMTiles, Protocol } from "pmtiles";
import { transformImageryRequest } from "@/features/try-fair/api/hot-imagery";
import type { CatalogEntry } from "@/features/dataset-catalog/types";
import { previewStyle } from "@/features/dataset-catalog/utils/overlay-style";

// Label tiles exist only near the imagery's own zoom, so a wide canvas is drawn there and scaled down.
const WIDTH = 1280;
const HEIGHT = 732;
const PIXEL_RATIO = 0.6;
const RENDER_TIMEOUT_MS = 30_000;
const RENDERER_COUNT = 3;

type PreviewSource = Pick<
  CatalogEntry,
  "kind" | "id" | "imageryUrl" | "overlay" | "geometry"
>;

type Renderer = { map: Promise<Map> | null; queue: Promise<unknown> };

const renderers: Renderer[] = Array.from({ length: RENDERER_COUNT }, () => ({
  map: null,
  queue: Promise.resolve(),
}));
addProtocol("pmtiles", new Protocol().tile);
const previews = new globalThis.Map<string, Promise<string>>();

const createMap = async (): Promise<Map> => {
  const container = document.createElement("div");
  container.style.cssText = `position:fixed;left:-9999px;top:0;width:${WIDTH}px;height:${HEIGHT}px`;
  container.setAttribute("aria-hidden", "true");
  document.body.appendChild(container);
  const map = new Map({
    container,
    style: { version: 8, sources: {}, layers: [] },
    interactive: false,
    attributionControl: false,
    fadeDuration: 0,
    pixelRatio: PIXEL_RATIO,
    canvasContextAttributes: { preserveDrawingBuffer: true },
    transformRequest: transformImageryRequest,
  });
  await map.once("load");
  return map;
};

/** Tippecanoe centres an archive on its densest tile, so the picture shows features. */
const frame = async (map: Map, source: PreviewSource): Promise<void> => {
  if (source.overlay) {
    const header = await new PMTiles(source.overlay.url).getHeader();
    map.jumpTo({
      center: [header.centerLon, header.centerLat],
      zoom: Math.max(header.minZoom, Math.min(header.maxZoom - 1, 18.5)),
    });
  } else if (source.geometry) {
    const [first] =
      source.geometry.type === "MultiPolygon"
        ? source.geometry.coordinates.map((coordinates) => ({
            type: "Polygon" as const,
            coordinates,
          }))
        : [source.geometry];
    const [west, south, east, north] = bbox(first);
    map.jumpTo({ center: [(west + east) / 2, (south + north) / 2], zoom: 18 });
  }
};

const render = async (
  renderer: Renderer,
  source: PreviewSource,
): Promise<string> => {
  renderer.map ??= createMap();
  const map = await renderer.map;
  await frame(map, source);
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(
      () =>
        reject(new Error(`Preview of ${source.kind} ${source.id} timed out`)),
      RENDER_TIMEOUT_MS,
    );
    map.setStyle(previewStyle(source, 1 / PIXEL_RATIO), { diff: false });
    map.once("style.load", () =>
      map.once("idle", () => {
        clearTimeout(timer);
        resolve();
      }),
    );
  });
  return new Promise((resolve, reject) =>
    map
      .getCanvas()
      .toBlob(
        (blob) =>
          blob
            ? resolve(URL.createObjectURL(blob))
            : reject(new Error("The map canvas gave no picture")),
        "image/jpeg",
        0.85,
      ),
  );
};

/** A few hidden maps draw all the pictures: browsers cap live WebGL maps per page. */
export const getPreview = (source: PreviewSource): Promise<string> => {
  const key = `${source.kind}-${source.id}-${Boolean(source.overlay)}`;
  const known = previews.get(key);
  if (known) return known;
  const renderer = renderers[previews.size % RENDERER_COUNT];
  const preview = renderer.queue.then(() => render(renderer, source));
  renderer.queue = preview.catch(() => previews.delete(key));
  previews.set(key, preview);
  return preview;
};

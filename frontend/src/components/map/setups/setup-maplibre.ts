import {
  addProtocol,
  getRTLTextPluginStatus,
  Map,
  type Point,
  setRTLTextPlugin,
} from "maplibre-gl";
import { BASEMAPS } from "@/enums";
import { MAP_STYLES, MAX_ZOOM_LEVEL } from "@/config";
import { Protocol } from "pmtiles";
import { BBOX } from "@/types";
import { transformImageryRequest } from "@/features/try-fair/api/hot-imagery";

/** Per map: when set, a Shift+drag box selects instead of zooming. */
export const boxSelectHandlers = new WeakMap<
  Map,
  (corners: [Point, Point]) => void
>();

export const setupMaplibreMap = (
  containerRef: React.RefObject<HTMLElement | null>,
  pmtiles: boolean,
  hash: boolean = false,
  initialBounds?: BBOX | null,
): Map => {
  // Check if RTL plugin is needed and set it
  if (getRTLTextPluginStatus() === "unavailable") {
    setRTLTextPlugin(
      "https://unpkg.com/@mapbox/mapbox-gl-rtl-text@0.2.3/mapbox-gl-rtl-text.min.js",
      true,
    );
  }

  if (pmtiles) {
    let protocol = new Protocol();
    addProtocol("pmtiles", protocol.tile);
  }

  const map = new Map({
    container: containerRef.current!,
    style: MAP_STYLES[BASEMAPS.OSM],
    center: [0, 0],
    zoom: 0.5,
    minZoom: 1,
    maxZoom: MAX_ZOOM_LEVEL,
    pitchWithRotate: false,
    transformRequest: transformImageryRequest,
    boxZoom: {
      boxZoomEnd: (target, start, end) => {
        const onSelect = boxSelectHandlers.get(target);
        if (onSelect) onSelect([start, end]);
        else
          target.fitScreenCoordinates(start, end, target.getBearing(), {
            linear: true,
          });
      },
    },
    ...(initialBounds
      ? {
          bounds: initialBounds,
          fitBoundsOptions: { padding: 40, maxZoom: 18, duration: 0 },
        }
      : {}),
  });

  // Prevent the map from rotating
  map.on("rotatestart", () => {
    map.setBearing(0);
  });

  map.on("rotate", () => {
    map.setBearing(0);
  });

  map.on("rotateend", () => {
    map.setBearing(0);
  });
  if (hash) {
    map.on("moveend", () => {
      const center = map.getCenter();
      const zoom = map.getZoom().toFixed(2);
      const lat = center.lat.toFixed(4);
      const lng = center.lng.toFixed(4);
      const newHash = `#${zoom}/${lat}/${lng}`;
      history.replaceState(null, "", newHash);
    });
  }

  return map;
};

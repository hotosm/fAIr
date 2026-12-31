import type { Map } from "maplibre-gl";
import { describe, expect, it, vi } from "vitest";
import { OSM_BASEMAP_LAYER_ID, TMS_LAYER_ID } from "@/config";
import {
  resultFitBox,
  showAllLayers,
} from "@/features/user-profile/components/map-requests/map-request-result-map";

const scene: [number, number, number, number] = [0, 0, 10, 10];
const point = (lng: number, lat: number): GeoJSON.Feature => ({
  type: "Feature",
  properties: {},
  geometry: { type: "Point", coordinates: [lng, lat] },
});

describe("resultFitBox", () => {
  it("fits to the features, not the whole requested area", () => {
    const result: GeoJSON.FeatureCollection = {
      type: "FeatureCollection",
      features: [point(4, 4), point(5, 6)],
    };

    expect(resultFitBox(result, scene)).toEqual([4, 4, 5, 6]);
  });

  it("falls back to the requested area for an empty or unloaded result", () => {
    const empty: GeoJSON.FeatureCollection = {
      type: "FeatureCollection",
      features: [],
    };

    expect(resultFitBox(empty, scene)).toEqual(scene);
    expect(resultFitBox(null, scene)).toEqual(scene);
  });
});

describe("showAllLayers", () => {
  it("shows the hidden result, imagery and basemap layers that exist", () => {
    const present = new Set([
      "try-fair-predictions-fill",
      TMS_LAYER_ID,
      OSM_BASEMAP_LAYER_ID,
    ]);
    const setLayoutProperty = vi.fn();
    const map = {
      getLayer: (id: string) => (present.has(id) ? { id } : undefined),
      setLayoutProperty,
    } as unknown as Map;
    showAllLayers(map);
    expect(setLayoutProperty.mock.calls).toEqual(
      [...present].map((id) => [id, "visibility", "visible"]),
    );
  });
});

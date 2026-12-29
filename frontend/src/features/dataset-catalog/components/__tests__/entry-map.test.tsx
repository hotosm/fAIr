import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { EntryMap } from "@/features/dataset-catalog/components/entry-map";
import { SOURCE_ID } from "@/features/try-fair/components/map/try-fair-prediction-results";
import type { CatalogEntry } from "@/features/dataset-catalog/types";

const FEATURES = "try-fair-predictions-fill";
const map = vi.hoisted(() => ({
  addSource: vi.fn(),
  addLayer: vi.fn(),
  removeLayer: vi.fn(),
  removeSource: vi.fn(),
  setLayerZoomRange: vi.fn(),
  fitBounds: vi.fn(),
  cooperativeGestures: { enable: vi.fn(), disable: vi.fn() },
  getStyle: () => ({}),
  getCanvas: () => ({ style: {} }),
  getSource: vi.fn((_id: string) => true),
  isSourceLoaded: vi.fn(),
  getLayer: (id: string) => id === "try-fair-predictions-fill",
  on: vi.fn((_event: string, ..._rest: unknown[]) => ({
    unsubscribe: () => {},
  })),
}));
const resultMap = vi.hoisted(() => vi.fn());
vi.mock("@/hooks/use-map-instance", () => ({
  useMapInstance: () => ({ map, mapContainerRef: { current: null } }),
}));
vi.mock("@/features/try-fair/components/map/result-map", () => ({
  ResultMap: (props: Record<string, ReactNode>) => {
    resultMap(props);
    return (
      <>
        {props.controls}
        {props.children}
      </>
    );
  },
}));

const AREA: GeoJSON.Polygon = {
  type: "Polygon",
  coordinates: [
    [
      [2, 2],
      [3, 2],
      [3, 3],
      [2, 2],
    ],
  ],
};
const renderMap = (
  geometry: GeoJSON.Geometry | null,
  beforeImageryUrl?: string,
  isLoading = false,
  kind = "training",
  area: GeoJSON.Polygon | null = AREA,
) =>
  render(
    <EntryMap
      entry={{ kind, beforeImageryUrl, geometry: area } as CatalogEntry}
      features={{
        type: "FeatureCollection",
        features: geometry
          ? [{ type: "Feature", geometry, properties: {} }]
          : [],
      }}
      isLoading={isLoading}
      classStyle={null}
      shares={[]}
      swipeLabels={["Before", "After"]}
    />,
  );
const POINT: GeoJSON.Point = { type: "Point", coordinates: [0, 0] };
const LINE: GeoJSON.LineString = {
  type: "LineString",
  coordinates: [
    [0, 0],
    [1, 1],
  ],
};

const pointer = { isTouch: false };

beforeEach(() => {
  pointer.isTouch = false;
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query === "(pointer: coarse)" && pointer.isTouch,
  }));
  vi.clearAllMocks();
  map.getSource.mockImplementation((id: string) =>
    [SOURCE_ID, "catalog-feature-clusters"].includes(id),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it.each([
  [POINT, 16],
  [LINE, 14],
])(
  "shows clusters, then the features themselves (%j from zoom %d)",
  (geometry, zoom) => {
    const { unmount } = renderMap(geometry);
    expect(map.addLayer.mock.calls.map(([{ maxzoom }]) => maxzoom)).toEqual([
      zoom,
      zoom,
      zoom,
    ]);
    expect(map.setLayerZoomRange.mock.calls).toEqual([[FEATURES, zoom, 24]]);

    unmount();
    expect(map.setLayerZoomRange).toHaveBeenLastCalledWith(FEATURES, 0, 24);
  },
);

it("keeps the features at every zoom beside a before image", () => {
  renderMap(POINT, "https://tiles.example/{z}/{x}/{y}");
  expect(map.addLayer).not.toHaveBeenCalled();
  expect(map.setLayerZoomRange).not.toHaveBeenCalled();
});

it("zooms by scrolling with a mouse", () => {
  renderMap(POINT);
  expect(map.cooperativeGestures.disable).toHaveBeenCalledOnce();
  expect(map.cooperativeGestures.enable).not.toHaveBeenCalled();
});

it("leaves one-finger scrolling to the page, except in full screen", () => {
  pointer.isTouch = true;
  renderMap(POINT);
  expect(map.cooperativeGestures.enable).toHaveBeenCalledOnce();
  expect(map.cooperativeGestures.disable).not.toHaveBeenCalled();

  Object.defineProperty(document, "fullscreenElement", {
    configurable: true,
    value: document.body,
  });
  document.dispatchEvent(new Event("fullscreenchange"));
  expect(map.cooperativeGestures.disable).toHaveBeenCalledOnce();
  Reflect.deleteProperty(document, "fullscreenElement");
  document.dispatchEvent(new Event("fullscreenchange"));
  expect(map.cooperativeGestures.enable).toHaveBeenCalledTimes(2);
});

const cover = () => screen.queryByRole("status", { name: "Loading map" });
const sourceData = (loaded: string[]) => {
  map.isSourceLoaded.mockImplementation((id: string) => loaded.includes(id));
  act(() =>
    map.on.mock.calls
      .filter(([event]) => event === "sourcedata")
      .forEach(([, listener]) => (listener as () => void)()),
  );
};

it("covers the map until its features and clusters are drawn", () => {
  renderMap(POINT);
  sourceData([SOURCE_ID]);
  expect(cover()).toBeInTheDocument();
  sourceData([SOURCE_ID, "catalog-feature-clusters"]);
  expect(cover()).toBeNull();
});

it("doesn't wait for clusters on a before and after map", () => {
  map.getSource.mockImplementation((id: string) => id === SOURCE_ID);
  renderMap(POINT, "https://example.org/{z}/{x}/{y}");
  sourceData([SOURCE_ID]);
  expect(cover()).toBeNull();
});

it("stays covered while the features load", () => {
  renderMap(POINT, undefined, true);
  sourceData([SOURCE_ID, "catalog-feature-clusters"]);
  expect(cover()).toBeInTheDocument();
});

it("shows a map without features once they are loaded", () => {
  renderMap(null);
  expect(cover()).toBeNull();
});

it.each([
  ["its labels", LINE, [0, 0, 1, 1]],
  ["its area when it has no labels", null, [2, 2, 3, 3]],
])("goes back to %s from anywhere on the map", (_shown, geometry, bounds) => {
  renderMap(geometry);
  map.fitBounds.mockClear();
  fireEvent.click(
    screen.getByRole("button", { name: "Show the whole dataset" }),
  );
  expect(map.fitBounds).toHaveBeenCalledExactlyOnceWith(
    bounds,
    expect.objectContaining({ maxZoom: 18 }),
  );
});

const outline = (side: "main" | "before") => {
  const { imagery, swipe } = resultMap.mock.lastCall![0];
  cleanup();
  map.addSource.mockClear();
  map.addLayer.mockClear();
  render(side === "main" ? imagery : swipe.underlay(map));
  return map.addSource.mock.calls;
};

it.each(["main", "before"] as const)(
  "outlines the area of a dataset on the %s map",
  (side) => {
    renderMap(null);
    expect(outline(side)).toEqual([
      ["catalog-area", { type: "geojson", data: AREA }],
    ]);
    expect(map.addLayer).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ type: "line", source: "catalog-area" }),
    );
  },
);

it("names the area in the legend", () => {
  renderMap(null);
  expect(resultMap.mock.lastCall![0].legendItems).toEqual([
    expect.objectContaining({ label: "Dataset area", fillOpacity: 0 }),
  ]);
});

it("draws no outline on a prediction", () => {
  renderMap(null, undefined, false, "predictions");
  expect(outline("main")).toEqual([]);
});

it("shows no area on a dataset without one", () => {
  renderMap(null, undefined, false, "training", null);
  expect(resultMap.mock.lastCall![0].legendItems).toEqual([]);
  expect(outline("main")).toEqual([]);
});

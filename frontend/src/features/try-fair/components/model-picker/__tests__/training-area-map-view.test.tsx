import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { expression } from "@maplibre/maplibre-gl-style-spec";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TrainingAreaMap } from "@/features/try-fair/components/model-picker/model-card-extras";
import type { BaseModelStacItem } from "@/features/try-fair/api/stac";

vi.stubGlobal(
  "ResizeObserver",
  class {
    observe() {}
    disconnect() {}
  },
);

const container = document.body.appendChild(document.createElement("div"));
const map = {
  getContainer: () => container,
  on: vi.fn(),
  getSource: vi.fn(() => undefined),
  addSource: vi.fn(),
  addLayer: vi.fn(),
  resize: vi.fn(),
  fitBounds: vi.fn(),
  zoomIn: vi.fn(),
  zoomOut: vi.fn(),
  scrollZoom: { enable: vi.fn(), disable: vi.fn() },
  dragRotate: { disable: vi.fn() },
  cooperativeGestures: { enable: vi.fn(), disable: vi.fn() },
};

vi.mock("@/features/try-fair/hooks/use-modal-map", () => ({
  useModalMap: () => ({ mapContainerRef: { current: null }, map }),
}));

const SPLITS_HREF = "https://data.example/splits.geojson";

const square = (west: number, south: number, east: number, north: number) => ({
  type: "Polygon",
  coordinates: [
    [
      [west, south],
      [east, south],
      [east, north],
      [west, north],
      [west, south],
    ],
  ],
});

const worldItem = {
  id: "tanks",
  geometry: square(-180, -90, 180, 90),
  links: [],
  assets: { splits: { href: SPLITS_HREF } },
  properties: { title: "Tanks", keywords: [] },
} as unknown as BaseModelStacItem;

afterEach(() => {
  cleanup();
  delete (document as { fullscreenElement?: unknown }).fullscreenElement;
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

const twoSplits = () =>
  vi.spyOn(globalThis, "fetch").mockResolvedValue(
    new Response(
      JSON.stringify({
        type: "FeatureCollection",
        features: [
          {
            type: "Feature",
            properties: { "ml-aoi:split": "train" },
            geometry: square(85.3, 27.68, 85.35, 27.72),
          },
          {
            type: "Feature",
            properties: { "ml-aoi:split": "test" },
            geometry: square(90.38, 23.75, 90.42, 23.8),
          },
        ],
      }),
    ),
  );

const renderMap = (item = worldItem) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <TrainingAreaMap item={item} />
    </QueryClientProvider>,
  );

const setFullScreen = (element: Element | null) => {
  Object.defineProperty(document, "fullscreenElement", {
    configurable: true,
    value: element,
  });
  act(() => {
    document.dispatchEvent(new Event("fullscreenchange"));
  });
};

describe("TrainingAreaMap view", () => {
  it("colours each cluster by its largest split, ties going to train, then validation", async () => {
    twoSplits();
    renderMap();
    await waitFor(() =>
      expect(map.addSource).toHaveBeenCalledWith(
        "model-training-area-markers",
        expect.objectContaining({
          cluster: true,
          clusterProperties: {
            train: ["+", ["get", "train"]],
            validate: ["+", ["get", "validate"]],
            test: ["+", ["get", "test"]],
          },
        }),
      ),
    );
    const layer = (id: string) =>
      map.addLayer.mock.calls.find(([added]) => added.id === id)![0];
    const color = expression.createExpression(
      layer("model-training-area-markers").paint["circle-color"],
      "layers[0].paint.circle-color",
    );
    const colorOf = (train: number, validate: number, test: number) =>
      color.result === "success" &&
      color.value.evaluate({ zoom: 2 }, {
        type: "Point",
        properties: { train, validate, test },
      } as never);

    expect(colorOf(3, 0, 5)).toBe("#E69F00");
    expect(colorOf(5, 0, 3)).toBe("#D73F3F");
    expect(colorOf(1, 4, 2)).toBe("#2B6CB0");
    expect(colorOf(2, 2, 2)).toBe("#D73F3F");
    expect(colorOf(0, 2, 2)).toBe("#2B6CB0");
  });

  it("zooms with the scroll wheel and shows the legend only in full screen", async () => {
    twoSplits();
    renderMap({
      ...worldItem,
      properties: {
        ...worldItem.properties,
        "fair:split": { train_count: 12, test_count: 3 },
      },
    } as BaseModelStacItem);
    await waitFor(() => expect(map.addSource).toHaveBeenCalled());

    setFullScreen(document.body);
    await waitFor(() => expect(map.scrollZoom.enable).toHaveBeenCalled());
    expect(map.cooperativeGestures.disable).toHaveBeenCalled();
    expect(screen.getByRole("button", { name: /legend/i })).toBeTruthy();
    expect(screen.getByText("Train (12)")).toBeTruthy();
    expect(screen.getByText("Test (3)")).toBeTruthy();

    map.scrollZoom.disable.mockClear();
    setFullScreen(null);
    expect(map.scrollZoom.disable).toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: /legend/i })).toBeNull();
  });

  it("frames the split areas, not a world-wide item geometry, and recenters on them", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          type: "FeatureCollection",
          features: [
            {
              type: "Feature",
              properties: { "ml-aoi:split": "train" },
              geometry: square(85.3, 27.68, 85.35, 27.72),
            },
            {
              type: "Feature",
              properties: { "ml-aoi:split": "test" },
              geometry: square(90.38, 23.75, 90.42, 23.8),
            },
          ],
        }),
      ),
    );
    const splitsView = [
      [85.3, 23.75],
      [90.42, 27.72],
    ];

    render(
      <QueryClientProvider client={new QueryClient()}>
        <TrainingAreaMap item={worldItem} />
      </QueryClientProvider>,
    );

    await waitFor(() =>
      expect(map.fitBounds).toHaveBeenCalledWith(splitsView, expect.anything()),
    );
    expect(map.scrollZoom.disable).toHaveBeenCalled();
    expect(map.cooperativeGestures.enable).toHaveBeenCalled();
    fireEvent.click(screen.getByLabelText("Zoom In"));
    expect(map.zoomIn).toHaveBeenCalled();
    fireEvent.click(screen.getByLabelText("Zoom Out"));
    expect(map.zoomOut).toHaveBeenCalled();
    map.fitBounds.mockClear();
    fireEvent.click(screen.getByRole("button", { name: /data splits/i }));
    expect(map.fitBounds).toHaveBeenCalledWith(splitsView, expect.anything());
  });

  it("frames the item geometry when the splits file holds no areas", async () => {
    const fetchSplits = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(
        new Response(
          JSON.stringify({ type: "FeatureCollection", features: [] }),
        ),
      );
    const kathmanduItem = {
      ...worldItem,
      geometry: square(85.3, 27.68, 85.35, 27.72),
    } as unknown as BaseModelStacItem;

    render(
      <QueryClientProvider client={new QueryClient()}>
        <TrainingAreaMap item={kathmanduItem} />
      </QueryClientProvider>,
    );

    await waitFor(() => expect(fetchSplits).toHaveBeenCalled());
    await screen.findByRole("button", { name: "Show the dataset extent" });
    await waitFor(() =>
      expect(map.fitBounds).toHaveBeenLastCalledWith(
        [
          [85.3, 27.68],
          [85.35, 27.72],
        ],
        expect.anything(),
      ),
    );
  });
});

import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TrainingAreaMap } from "@/features/try-fair/components/model-picker/model-card-extras";
import type { BaseModelStacItem } from "@/features/try-fair/api/stac";

const map = {
  getSource: vi.fn(() => undefined),
  addSource: vi.fn(),
  addLayer: vi.fn(),
  resize: vi.fn(),
  fitBounds: vi.fn(),
  zoomIn: vi.fn(),
  zoomOut: vi.fn(),
  scrollZoom: { disable: vi.fn() },
  dragRotate: { disable: vi.fn() },
  cooperativeGestures: { enable: vi.fn() },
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
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

describe("TrainingAreaMap view", () => {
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

import { cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { ModelInputPreviewMap } from "@/features/try-fair/components/imagery/model-input-preview-map";
import { useGridScreenGeometry } from "@/features/try-fair/hooks/use-grid-screen-geometry";
import type { Feature } from "@/types";

const map = {
  fitBounds: vi.fn(),
  isStyleLoaded: vi.fn(() => true),
  getStyle: vi.fn(() => ({
    layers: [{ id: "background" }, { id: "try-fair-predictions-circle" }],
  })),
  getSource: vi.fn(),
  getLayer: vi.fn(),
  addSource: vi.fn(),
  addLayer: vi.fn(),
  removeLayer: vi.fn(),
  removeSource: vi.fn(),
  once: vi.fn(),
  off: vi.fn(),
};

vi.mock("@/features/try-fair/hooks/use-imagery-modal-map", () => ({
  useImageryModalMap: () => ({ map, mapContainerRef: { current: null } }),
}));
vi.mock(
  "@/features/try-fair/hooks/use-grid-screen-geometry",
  async (importOriginal) => ({
    ...(await importOriginal<
      typeof import("@/features/try-fair/hooks/use-grid-screen-geometry")
    >()),
    useGridScreenGeometry: vi.fn(),
  }),
);
vi.mock(
  "@/features/try-fair/components/map/try-fair-prediction-results",
  () => ({
    ALL_LAYER_IDS: ["try-fair-predictions-fill", "try-fair-predictions-circle"],
    TryFairPredictionsLayer: () => null,
  }),
);
vi.mock("@/components/map", () => ({
  MapComponent: ({ children }: { children: ReactNode }) => (
    <div>{children}</div>
  ),
}));

const aoi = {
  type: "Feature",
  properties: {},
  geometry: {
    type: "Polygon",
    coordinates: [
      [
        [85, 27],
        [85.01, 27],
        [85.01, 27.01],
        [85, 27],
      ],
    ],
  },
} as Feature;

const renderPreview = (
  area: Parameters<typeof ModelInputPreviewMap>[0]["area"],
) =>
  render(
    <ModelInputPreviewMap
      bbox={[85, 27, 85.01, 27.01]}
      area={area}
      features={null}
      isPoints={false}
      label="Preview"
    />,
  );

describe("ModelInputPreviewMap", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(useGridScreenGeometry).mockImplementation(({ anchor }) =>
      anchor
        ? {
            verticalLines: [{ x1: 0, y1: 0, x2: 0, y2: 10 }],
            horizontalLines: [{ x1: 0, y1: 0, x2: 10, y2: 0 }],
            exportButtonPosition: { x: 10, y: 0 },
          }
        : null,
    );
  });
  afterEach(cleanup);

  it("draws the AOI under the first predictions layer, with no grid", () => {
    const { container } = renderPreview({ aoi });

    expect(map.addSource).toHaveBeenCalledWith("model-input-aoi", {
      type: "geojson",
      data: aoi,
    });
    expect(
      map.addLayer.mock.calls.map(([layer, before]) => [layer.id, before]),
    ).toEqual([
      ["model-input-aoi-fill", "try-fair-predictions-circle"],
      ["model-input-aoi-outline", "try-fair-predictions-circle"],
    ]);
    expect(container.querySelector("polyline")).toBeNull();
  });

  it("draws the try-now grid over the map, with no AOI", () => {
    const { container } = renderPreview({ grid: { x: 1, y: 2, z: 18 } });

    expect(useGridScreenGeometry).toHaveBeenCalledWith(
      expect.objectContaining({ anchor: { x: 1, y: 2, z: 18 } }),
    );
    expect(container.querySelectorAll("svg polyline")).toHaveLength(2);
    expect(map.addLayer).not.toHaveBeenCalled();
  });
});

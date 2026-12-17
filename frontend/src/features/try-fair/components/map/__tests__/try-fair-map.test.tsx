import { render, screen } from "@testing-library/react";
import type { Map } from "maplibre-gl";
import type { ComponentProps } from "react";
import { describe, expect, it, vi } from "vitest";
import { TryFairMapOutputType } from "@/enums/try-fair";
import { TryFairMap } from "@/features/try-fair/components/map/try-fair-map";
import { TRY_FAIR_INITIAL_MAP_ZOOM } from "@/features/try-fair/utils/common";

vi.mock("@/components/map", () => ({ MapComponent: () => null }));
vi.mock("@/features/try-fair/components/map/draggable-grid", () => ({
  TryFairDraggableGrid: () => <div data-testid="grid" />,
}));
vi.mock("@/features/try-fair/components/map/try-fair-swipe", () => ({
  SWIPE_LABEL_INSET: { phone: 0, desktop: 0 },
  TryFairSwipe: () => null,
}));
vi.mock(
  "@/features/try-fair/components/map/try-fair-prediction-results",
  () => ({
    TryFairPredictionsLayer: () => null,
  }),
);
vi.mock("@/features/try-fair/components/map/try-fair-layer-control", () => ({
  TryFairLayerControl: () => null,
}));
vi.mock("@/features/try-fair/components/map/try-fair-download-button", () => ({
  TryFairDownloadButton: () => null,
}));
vi.mock("@/components/map/controls", () => ({
  FitToBounds: () => null,
  ZoomControls: () => null,
}));

const renderMap = (props: Partial<ComponentProps<typeof TryFairMap>>) => {
  const handler = { enable: vi.fn(), disable: vi.fn() };
  const map = {
    jumpTo: vi.fn(),
    ...Object.fromEntries(
      [
        "dragPan",
        "dragRotate",
        "scrollZoom",
        "boxZoom",
        "doubleClickZoom",
        "keyboard",
        "touchZoomRotate",
        "touchPitch",
      ].map((name) => [name, handler]),
    ),
  };
  render(
    <TryFairMap
      map={map as unknown as Map}
      mapContainerRef={{ current: null }}
      outputType={TryFairMapOutputType.POLYGON}
      tileServerURL=""
      tileLoading={false}
      tileServiceValid={false}
      onBBoxChange={vi.fn()}
      predictions={null}
      predictionBBox={null}
      canFitToBounds
      {...props}
    />,
  );
  return map;
};

describe("TryFairMap without imagery", () => {
  it("shows the notice and no grid, and stays on the link's area", () => {
    const map = renderMap({
      hasImagery: false,
      notice: "Select a model and imagery to start",
      imageryCenter: [85.52, 27.63],
    });
    expect(
      screen.getByText("Select a model and imagery to start"),
    ).toBeInTheDocument();
    expect(screen.queryByTestId("grid")).not.toBeInTheDocument();
    expect(map.jumpTo).toHaveBeenCalledWith({
      center: [85.52, 27.63],
      zoom: TRY_FAIR_INITIAL_MAP_ZOOM,
    });
  });

  it("keeps the default view without an area", () => {
    const map = renderMap({ hasImagery: false });
    expect(map.jumpTo).not.toHaveBeenCalled();
  });

  it("shows the grid and leaves the camera alone once imagery is chosen", () => {
    const map = renderMap({ imageryCenter: [85.52, 27.63] });
    expect(screen.getByTestId("grid")).toBeInTheDocument();
    expect(map.jumpTo).not.toHaveBeenCalled();
  });
});

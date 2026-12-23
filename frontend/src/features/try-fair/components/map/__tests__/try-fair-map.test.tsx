import { act, render, screen } from "@testing-library/react";
import type { Map } from "maplibre-gl";
import type { ComponentProps } from "react";
import { describe, expect, it, vi } from "vitest";
import { TryFairMapOutputType } from "@/enums/try-fair";
import { TryFairMap } from "@/features/try-fair/components/map/try-fair-map";
import { TRY_FAIR_INITIAL_MAP_ZOOM } from "@/features/try-fair/utils/common";

vi.mock("@/components/map", () => ({ MapComponent: () => null }));
const grid = vi.hoisted(() => ({
  onBBoxChange: undefined as
    | ((bbox: [number, number, number, number], zoom: number) => void)
    | undefined,
}));
vi.mock("@/features/try-fair/components/map/draggable-grid", () => ({
  TryFairDraggableGrid: (props: { onBBoxChange: typeof grid.onBBoxChange }) => {
    grid.onBBoxChange = props.onBBoxChange;
    return <div data-testid="grid" />;
  },
}));
const swipe = vi.hoisted(() => ({ feedback: undefined as unknown }));
vi.mock("@/features/try-fair/components/map/try-fair-swipe", () => ({
  SWIPE_LABEL_INSET: { phone: 0, desktop: 0 },
  TryFairSwipe: (props: { feedback: unknown }) => {
    swipe.feedback = props.feedback;
    return null;
  },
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
    resize: vi.fn(),
    fitBounds: vi.fn(),
    getBounds: () => ({
      contains: ([lng, lat]: [number, number]) =>
        lng > -13.4 && lng < -13.1 && lat > 8.3 && lat < 8.6,
    }),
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
  const element = (extra: Partial<ComponentProps<typeof TryFairMap>> = {}) => (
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
      {...extra}
    />
  );
  const view = render(element());
  return Object.assign(map, {
    rerender: (extra: Partial<ComponentProps<typeof TryFairMap>>) =>
      view.rerender(element(extra)),
  });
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

describe("TryFairMap moving to new imagery", () => {
  const moveTo = (
    center: [number, number],
    gridBBox: [number, number, number, number],
  ) => {
    const map = renderMap({ imageryCenter: [-13.24, 8.48] });
    map.rerender({ imageryCenter: center });
    act(() => grid.onBBoxChange?.(gridBBox, 20));
    return map.fitBounds.mock.lastCall?.[1];
  };

  it("jumps to imagery in another place instead of flying across the world", () => {
    expect(
      moveTo([-74.14, 4.63], [-74.141, 4.628, -74.137, 4.63]),
    ).toMatchObject({ duration: 0 });
  });

  it("animates a move within the current view", () => {
    expect(
      moveTo([-13.25, 8.47], [-13.251, 8.469, -13.249, 8.471]),
    ).not.toMatchObject({ duration: 0 });
  });
});

describe("TryFairMap swipe marks", () => {
  const feedback = { selectedIds: [] } as never;

  it("hands the marks to the pre/post swipe", () => {
    renderMap({ feedback });
    expect(swipe.feedback).toBe(feedback);
  });

  it("keeps them off another result being compared", () => {
    renderMap({
      feedback,
      comparison: { result: {} as never, labels: ["A", "B"] },
    });
    expect(swipe.feedback).toBeNull();
  });
});

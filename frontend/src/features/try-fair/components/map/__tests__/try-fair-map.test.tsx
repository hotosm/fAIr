import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import type { Map } from "maplibre-gl";
import type { ComponentProps } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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
const swipe = vi.hoisted(() => ({
  feedback: undefined as unknown,
  classStyle: undefined as unknown,
}));
vi.mock("@/features/try-fair/components/map/try-fair-swipe", () => ({
  SWIPE_LABEL_INSET: { phone: 0, desktop: 0 },
  TryFairSwipe: (props: { feedback: unknown; classStyle: unknown }) => {
    swipe.feedback = props.feedback;
    swipe.classStyle = props.classStyle;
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

describe("TryFairMap opening a link", () => {
  it("fits the map to the first grid when the link has an area", () => {
    const map = renderMap({ imageryCenter: [85.52, 27.63] });
    act(() => grid.onBBoxChange?.([85.519, 27.629, 85.521, 27.631], 20));
    expect(map.fitBounds).toHaveBeenCalledTimes(1);
  });

  it("leaves the view alone on the first grid without an area", () => {
    const map = renderMap({});
    act(() => grid.onBBoxChange?.([85.519, 27.629, 85.521, 27.631], 20));
    expect(map.fitBounds).not.toHaveBeenCalled();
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
      comparison: { id: "a|b", result: {} as never, labels: ["A", "B"] },
    });
    expect(swipe.feedback).toBeNull();
  });
});

describe("TryFairMap comparison legends", () => {
  const width = window.innerWidth;
  beforeEach(() => {
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        disconnect() {}
      },
    );
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    window.innerWidth = width;
  });
  const points = (count: number): GeoJSON.FeatureCollection => ({
    type: "FeatureCollection",
    features: Array.from({ length: count }, () => ({
      type: "Feature",
      properties: {},
      geometry: { type: "Point", coordinates: [0, 0] },
    })),
  });
  const comparedStyle = {
    property: "damage_class",
    classes: [
      { value: 3, label: "destroyed", color: "#E53935", nodata: false },
    ],
    colored: true,
    variables: [],
  };

  const destroyed = (count: number): GeoJSON.FeatureCollection => ({
    type: "FeatureCollection",
    features: points(count).features.map((feature) => ({
      ...feature,
      properties: { damage_class: 3 },
    })),
  });
  const compare = (
    activeStyle: typeof comparedStyle | null,
    showLegend: boolean,
  ) =>
    renderMap({
      outputType: TryFairMapOutputType.POINTS,
      predictions: destroyed(2),
      predictionClassStyle: activeStyle,
      showLegend,
      comparison: {
        id: "compared|active",
        result: { predictions: destroyed(3) } as never,
        labels: ["Compared model", "Active model"],
        classStyle: comparedStyle,
      },
    });

  it("folds each model's classes under its title when the models class features differently", () => {
    compare(null, false);

    const compared = screen.getByRole("button", { name: "Compared model" });
    expect(compared).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("Destroyed (3)")).not.toBeInTheDocument();
    fireEvent.click(compared);
    fireEvent.click(screen.getByRole("button", { name: "Active model" }));
    expect(screen.getByText("Destroyed (3)")).toBeInTheDocument();
    expect(screen.getByText("2 features detected")).toBeInTheDocument();
    expect(swipe.classStyle).toBe(comparedStyle);
  });

  it("waits for the compared model's classes before showing its legend", () => {
    renderMap({
      outputType: TryFairMapOutputType.POINTS,
      predictions: destroyed(2),
      predictionClassStyle: comparedStyle,
      showLegend: false,
      comparison: {
        id: "compared|active",
        result: { predictions: destroyed(3) } as never,
        labels: ["Compared model", "Active model"],
        classStyle: undefined,
      },
    });

    expect(screen.queryByText("Compared model")).not.toBeInTheDocument();
  });

  it("folds the legend again when another result is compared", () => {
    const comparison = {
      id: "compared|active",
      result: { predictions: destroyed(3) } as never,
      labels: ["Compared model", "Active model"] as [string, string],
      classStyle: comparedStyle,
    };
    const view = renderMap({
      outputType: TryFairMapOutputType.POINTS,
      predictions: destroyed(2),
      predictionClassStyle: null,
      showLegend: false,
      comparison,
    });
    fireEvent.click(screen.getByRole("button", { name: "Compared model" }));

    view.rerender({ comparison: { ...comparison, id: "other run|active" } });
    expect(
      screen.getByRole("button", { name: "Compared model" }),
    ).toHaveAttribute("aria-expanded", "false");
  });

  it("keeps one legend when both models class features alike", () => {
    compare({ ...comparedStyle }, true);

    expect(screen.queryByText("Compared model")).not.toBeInTheDocument();
    expect(screen.getByText("Destroyed (2)")).toBeInTheDocument();
  });

  it("shows the folded comparison legend on phones too", () => {
    window.innerWidth = 390;
    renderMap({
      outputType: TryFairMapOutputType.POINTS,
      predictions: destroyed(2),
      showLegend: false,
      comparison: {
        id: "compared|active",
        result: { predictions: destroyed(3) } as never,
        labels: ["Compared model", "Active model"],
        classStyle: comparedStyle,
      },
    });

    fireEvent.click(screen.getByRole("button", { name: /^Legend/ }));
    expect(
      screen.getByRole("button", { name: "Compared model" }),
    ).toHaveAttribute("aria-expanded", "false");
  });

  it("hides the legend on phones while the Results panel counts", () => {
    window.innerWidth = 390;
    renderMap({
      outputType: TryFairMapOutputType.POINTS,
      predictions: points(2),
      showLegend: false,
    });
    expect(screen.queryByText("2 features detected")).not.toBeInTheDocument();
  });

  it("stacks the folded legend above what it is given on phones", () => {
    window.innerWidth = 390;
    renderMap({
      outputType: TryFairMapOutputType.POINTS,
      predictions: destroyed(2),
      predictionClassStyle: comparedStyle,
      showLegend: true,
      belowLegend: <p>Results card</p>,
    });

    const legend = screen.getByRole("button", { name: /Legend/ });
    expect(legend).toHaveAttribute("aria-expanded", "false");
    expect(
      legend.compareDocumentPosition(screen.getByText("Results card")) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("shows what it is given under the legend", () => {
    renderMap({
      outputType: TryFairMapOutputType.POINTS,
      predictions: points(1),
      belowLegend: <p>Results card</p>,
    });

    expect(screen.getByText("Results card")).toBeInTheDocument();
  });
});

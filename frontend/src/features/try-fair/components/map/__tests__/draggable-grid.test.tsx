import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Map } from "maplibre-gl";
import { TryFairDraggableGrid } from "@/features/try-fair/components/map/draggable-grid";
import { TryFairMapOutputType } from "@/enums/try-fair";
import type { PredictionClassStyle } from "@/features/try-fair/utils/prediction-classes";
import { setShowHoverDetails } from "@/features/try-fair/hooks/use-show-hover-details";

const session = vi.hoisted(() => ({ signedInAdvanced: false }));

vi.mock("@/app/providers/auth-provider", () => ({
  useAuth: () => ({ isAuthenticated: session.signedInAdvanced }),
}));
vi.mock("@/features/try-fair/hooks/use-try-fair-params", () => ({
  useTryFairParams: () => ({
    mappingMode: session.signedInAdvanced ? "advanced" : "basic",
  }),
}));
vi.mock("@/features/try-fair/utils/prediction-classes", () => ({
  describePredictedFeature: () => [{ label: "Damage", value: "Destroyed" }],
}));
vi.mock("@/features/try-fair/hooks/use-tile-grid", () => ({
  useTileGrid: () => ({ anchor: { x: 0, y: 0, z: 18 }, setAnchor: vi.fn() }),
}));
vi.mock("@/features/try-fair/hooks/use-grid-drag", () => ({
  useGridDrag: () => ({ isDragging: false, handlePointerDown: vi.fn() }),
}));
vi.mock("@/features/try-fair/hooks/use-grid-visibility", () => ({
  useGridVisibility: () => ({ isOffScreen: false }),
}));
vi.mock("@/features/try-fair/hooks/use-grid-screen-geometry", () => ({
  screenLineToPointsAttr: () => "0,0 1,1",
  useGridScreenGeometry: () => ({
    verticalLines: [
      { x1: 100, y1: 100, x2: 100, y2: 300 },
      { x1: 300, y1: 100, x2: 300, y2: 300 },
    ],
    horizontalLines: [
      { x1: 100, y1: 100, x2: 300, y2: 100 },
      { x1: 100, y1: 300, x2: 300, y2: 300 },
    ],
    exportButtonPosition: { x: 300, y: 100 },
  }),
}));

const map = { on: vi.fn(), off: vi.fn() } as unknown as Map;

const renderGrid = () => {
  const container = document.createElement("div");
  Object.defineProperty(container, "clientHeight", { value: 1000 });
  const { container: rendered } = render(
    <TryFairDraggableGrid
      map={map}
      mapContainerRef={{ current: container }}
      onBBoxChange={vi.fn()}
    />,
  );
  return () =>
    (rendered.querySelector("polygon")?.getAttribute("class") ?? "").split(" ");
};

afterEach(() => {
  cleanup();
  session.signedInAdvanced = false;
  setShowHoverDetails(true);
});

describe("TryFairDraggableGrid drag surface", () => {
  it("shows the move cursor over the grid, unlike the map's hand", () => {
    expect(renderGrid()()).toContain("cursor-move");
  });

  it("lets a Shift+drag through to the map's box select", () => {
    const gridClasses = renderGrid();
    expect(gridClasses()).toContain("pointer-events-auto");
    fireEvent.keyDown(window, { key: "Shift", shiftKey: true });
    expect(gridClasses()).toContain("pointer-events-none");
    fireEvent.keyUp(window, { key: "Shift", shiftKey: false });
    expect(gridClasses()).toContain("pointer-events-auto");
  });

  it("stops letting the pointer through when the window loses focus with Shift held", () => {
    const gridClasses = renderGrid();
    fireEvent.keyDown(window, { key: "Shift", shiftKey: true });
    fireEvent.blur(window);
    expect(gridClasses()).toContain("pointer-events-auto");
  });
});

describe("TryFairDraggableGrid hover details", () => {
  const hoverPrediction = () => {
    session.signedInAdvanced = true;
    const featureMap = {
      on: vi.fn(),
      off: vi.fn(),
      getLayer: () => ({}),
      getCanvas: () => ({ getBoundingClientRect: () => ({ left: 0, top: 0 }) }),
      queryRenderedFeatures: () => [{ properties: {} }],
    } as unknown as Map;
    const container = document.createElement("div");
    Object.defineProperty(container, "clientHeight", { value: 1000 });
    const { container: rendered } = render(
      <TryFairDraggableGrid
        map={featureMap}
        mapContainerRef={{ current: container }}
        onBBoxChange={vi.fn()}
        outputType={TryFairMapOutputType.POLYGON}
        classStyle={{} as PredictionClassStyle}
      />,
    );
    fireEvent.pointerMove(rendered.querySelector("polygon")!, {
      clientX: 150,
      clientY: 150,
    });
  };

  it("shows a prediction's details on hover by default", () => {
    hoverPrediction();
    expect(screen.getByText("Destroyed")).toBeTruthy();
  });

  it("shows nothing on hover when the user turned hover details off", () => {
    setShowHoverDetails(false);
    hoverPrediction();
    expect(screen.queryByText("Destroyed")).toBeNull();
  });
});

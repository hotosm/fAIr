import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TryFairPointsLegend } from "@/features/try-fair/components/map/points-legend";
import { TryFairPolygonLegend } from "@/features/try-fair/components/map/polygon-legend";

const screenSize = vi.hoisted(() => ({ isSmallViewport: false }));
vi.mock("@/hooks/use-screen-size", () => ({ default: () => screenSize }));

const collection = (count: number): GeoJSON.FeatureCollection => ({
  type: "FeatureCollection",
  features: Array.from({ length: count }, () => ({
    type: "Feature",
    properties: {},
    geometry: { type: "Point", coordinates: [0, 0] },
  })),
});

describe("TryFairPolygonLegend", () => {
  afterEach(cleanup);

  it("says an empty result detected 0 features", () => {
    render(<TryFairPolygonLegend predictions={collection(0)} />);

    expect(screen.getByText("0 features detected")).toBeTruthy();
  });

  it("counts the features of a result", () => {
    render(<TryFairPolygonLegend predictions={collection(1)} />);

    expect(screen.getByText("1 feature detected")).toBeTruthy();
  });

  it("uses the Results card's text sizes: a small title and extra-small rows", () => {
    render(<TryFairPolygonLegend predictions={collection(1)} />);

    expect(screen.getByText("Legend").className).toContain("text-sm");
    expect(
      screen.getByText("1 feature detected").closest("p")?.className,
    ).toContain("text-xs");
  });

  it("keeps one width on desktop and wraps a long class name", () => {
    render(<TryFairPolygonLegend predictions={collection(1)} />);

    const row = screen.getByText("1 feature detected").closest("p");
    expect(row?.className).toContain("break-words");
    expect(row?.className).not.toContain("text-nowrap");
    expect(row?.closest("button")?.classList).toContain("w-60");
  });

  it("renders nothing before a result loads", () => {
    const { container } = render(<TryFairPolygonLegend predictions={null} />);

    expect(container.innerHTML).toBe("");
  });
});

describe("TryFairPointsLegend", () => {
  afterEach(cleanup);

  it("says an empty result detected 0 features", () => {
    render(<TryFairPointsLegend predictions={collection(0)} />);

    expect(screen.getByText("0 features detected")).toBeTruthy();
  });
});

describe("TryFairPolygonLegend in the try-now map column", () => {
  let resized = () => {};
  const renderInColumn = (
    contentHeight: number,
    columnHeight: number,
    position: "static" | "bottom-right" = "static",
  ) => {
    const column = document.createElement("div");
    Object.defineProperty(column, "scrollHeight", { value: contentHeight });
    Object.defineProperty(column, "clientHeight", { value: columnHeight });
    document.body.appendChild(column);
    return render(
      <TryFairPolygonLegend predictions={collection(1)} position={position} />,
      { container: column },
    );
  };

  beforeEach(() => {
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(callback: () => void) {
          resized = callback;
        }
        observe() {
          resized();
        }
        disconnect() {
          resized = () => {};
        }
      },
    );
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    screenSize.isSmallViewport = false;
  });

  it("starts folded on a phone, where it floats over the map, and opens on tap", () => {
    screenSize.isSmallViewport = true;
    renderInColumn(100, 300);

    expect(screen.queryByText("1 feature detected")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { expanded: false }));
    expect(screen.getByText("1 feature detected")).toBeInTheDocument();
  });

  it("is folded on a phone from its very first render", () => {
    screenSize.isSmallViewport = true;
    const html = renderToString(
      <TryFairPolygonLegend predictions={collection(1)} position="static" />,
    );

    expect(html).not.toContain("1 feature detected");
    expect(html).toContain('aria-expanded="false"');
  });

  it("wraps long class names on a phone so the list only scrolls down", () => {
    screenSize.isSmallViewport = true;
    renderInColumn(100, 300);
    fireEvent.click(screen.getByRole("button", { expanded: false }));

    expect(
      screen.getByText("1 feature detected").closest("p")?.className,
    ).toContain("break-words");
  });

  it("starts folded when its column can't fit everything", () => {
    renderInColumn(301, 300);

    expect(screen.getByRole("button", { name: /^Legend/ })).toHaveAttribute(
      "aria-expanded",
      "false",
    );
    expect(screen.queryByText("1 feature detected")).not.toBeInTheDocument();
  });

  it("stays open on other maps, where it floats in a corner", () => {
    renderInColumn(301, 300, "bottom-right");

    expect(screen.getByText("1 feature detected")).toBeInTheDocument();
  });

  it("stays open when its column fits everything", () => {
    renderInColumn(300, 300);

    expect(screen.getByText("1 feature detected")).toBeInTheDocument();
  });

  it("stays open once the user opens it, even if its column overflows again", () => {
    renderInColumn(301, 300);

    fireEvent.click(screen.getByRole("button", { name: /^Legend/ }));
    act(() => resized());
    expect(screen.getByText("1 feature detected")).toBeInTheDocument();
  });
});

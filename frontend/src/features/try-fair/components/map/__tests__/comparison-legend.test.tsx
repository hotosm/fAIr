import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TryFairComparisonLegend } from "@/features/try-fair/components/map/comparison-legend";

const screenSize = vi.hoisted(() => ({ isSmallViewport: false }));
vi.mock("@/hooks/use-screen-size", () => ({ default: () => screenSize }));

const sides = [
  {
    title: "Compared model",
    items: [{ label: "Destroyed (3)", fillColor: "#E53935", fillOpacity: 1 }],
  },
  {
    title: "Active model",
    items: [{ label: "Damaged (2)", fillColor: "#E53935", fillOpacity: 1 }],
  },
];

const renderInColumn = (contentHeight: number, columnHeight: number) => {
  const column = document.createElement("div");
  Object.defineProperty(column, "scrollHeight", { value: contentHeight });
  Object.defineProperty(column, "clientHeight", { value: columnHeight });
  document.body.appendChild(column);
  return render(<TryFairComparisonLegend sides={sides} />, {
    container: column,
  });
};

let resized = () => {};

describe("TryFairComparisonLegend", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    screenSize.isSmallViewport = false;
  });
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

  it("folds each model's classes under its name", () => {
    renderInColumn(100, 300);

    expect(screen.queryByText("Destroyed (3)")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Compared model" }));
    expect(screen.getByText("Destroyed (3)")).toBeInTheDocument();
  });

  it("sets a fixed width and wrapping rows on desktop", () => {
    renderInColumn(100, 300);
    fireEvent.click(screen.getByRole("button", { name: "Compared model" }));

    const row = screen.getByText("Destroyed (3)").closest("p");
    expect(row?.className).toContain("break-words");
    expect(
      screen.getByRole("button", { name: /^Legend/ }).parentElement?.classList,
    ).toContain("w-60");
  });

  it("is folded on a phone from its very first render", () => {
    screenSize.isSmallViewport = true;
    const html = renderToString(<TryFairComparisonLegend sides={sides} />);

    expect(html).not.toContain("Compared model");
    expect(html).toContain('aria-expanded="false"');
  });

  it("starts folded on a phone like the normal legend and opens on tap", () => {
    screenSize.isSmallViewport = true;
    renderInColumn(100, 300);

    expect(
      screen.queryByRole("button", { name: "Compared model" }),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /^Legend/ }));
    expect(
      screen.getByRole("button", { name: "Compared model" }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Hide legend" }));
    expect(
      screen.queryByRole("button", { name: "Compared model" }),
    ).not.toBeInTheDocument();
  });

  it("starts folded when its column can't fit everything", () => {
    renderInColumn(301, 300);

    expect(
      screen.queryByRole("button", { name: "Compared model" }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Legend/ })).toHaveAttribute(
      "aria-expanded",
      "false",
    );
  });

  it("stays open once the user opens it, even if its column overflows again", () => {
    renderInColumn(301, 300);

    fireEvent.click(screen.getByRole("button", { name: /^Legend/ }));
    act(() => resized());
    expect(
      screen.getByRole("button", { name: "Compared model" }),
    ).toBeInTheDocument();
  });
});

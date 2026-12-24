import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useResultsBesideLegend } from "@/features/try-fair/hooks/use-results-beside-legend";

const sized = (props: { offsetHeight?: number; clientHeight?: number }) => {
  const element = document.createElement("div");
  Object.entries(props).forEach(([key, value]) =>
    Object.defineProperty(element, key, { value }),
  );
  return element;
};

const observers: (() => void)[] = [];

const render = (mapHeight: number, sidebarHeight: number) => {
  const panel = document.createElement("div");
  panel.append(sized({ offsetHeight: sidebarHeight }));
  const { result } = renderHook(() =>
    useResultsBesideLegend(
      { current: sized({ clientHeight: mapHeight }) },
      panel,
      sized({ offsetHeight: 100 }),
    ),
  );
  act(() => observers.forEach((notify) => notify()));
  return result.current;
};

describe("useResultsBesideLegend", () => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(callback: () => void) {
        observers.push(callback);
      }
      observe() {}
      disconnect() {}
    },
  );
  afterEach(() => {
    observers.length = 0;
  });

  // 500 px map: 468 px for the panel; sidebar + 12 px gap + 100 px card.
  it("keeps the Results card in the side panel when both fit", () => {
    expect(render(500, 356)).toBe(false);
  });

  it("moves it beside the legend when they don't", () => {
    expect(render(500, 357)).toBe(true);
  });
});

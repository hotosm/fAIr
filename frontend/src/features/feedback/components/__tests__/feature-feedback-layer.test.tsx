import { fireEvent, render } from "@testing-library/react";
import { createRef } from "react";
import type { Map } from "maplibre-gl";
import { describe, expect, it, vi } from "vitest";
import { boxSelectHandlers } from "@/components/map/setups/setup-maplibre";
import { FeatureFeedbackLayer } from "@/features/feedback/components/feature-feedback-layer";
import type { FeatureFeedbackState } from "@/features/feedback/hooks/use-feature-feedback";

const predictions: GeoJSON.FeatureCollection = {
  type: "FeatureCollection",
  features: [],
};

const handlers: Record<string, (e: unknown) => void> = {};

const makeMap = (hitId: number | undefined) => {
  const canvas = document.createElement("canvas");
  canvas.getBoundingClientRect = () =>
    ({ left: 0, top: 0, width: 500, height: 500 }) as DOMRect;
  return {
    getCanvas: () => canvas,
    getStyle: () => ({}),
    getSource: () => undefined,
    addSource: vi.fn(),
    addLayer: vi.fn(),
    moveLayer: vi.fn(),
    getLayer: () => ({}),
    queryRenderedFeatures: vi.fn(() =>
      hitId === undefined ? [] : [{ id: hitId }],
    ),
    project: () => ({ x: 0, y: 0 }),
    on: vi.fn((type: string, handler: (e: unknown) => void) => {
      handlers[type] = handler;
    }),
    off: vi.fn(),
  } as unknown as Map;
};

const makeFeedback = (): FeatureFeedbackState => ({
  verdicts: {},
  selectedIds: [],
  isSaving: false,
  select: vi.fn(),
  addToSelection: vi.fn(),
  toggleVerdict: vi.fn(),
  markSelected: vi.fn(),
  validFeatures: predictions,
  invalidFeatures: predictions,
});

// jsdom has no PointerEvent, so fireEvent.pointerDown drops clientX/clientY.
const pointerDown = (target: Element, clientX: number, clientY: number) =>
  target.dispatchEvent(
    new MouseEvent("pointerdown", { bubbles: true, clientX, clientY }),
  );

const setup = (hitId: number | undefined, multiSelect = false) => {
  const containerRef = createRef<HTMLDivElement>();
  const feedback = makeFeedback();
  const map = makeMap(hitId);
  const { container } = render(
    <div ref={containerRef}>
      {/* Stand-in for the draggable grid's SVG drag surface. */}
      <svg>
        <polygon data-testid="grid-surface" />
      </svg>
      <FeatureFeedbackLayer
        map={map}
        containerRef={containerRef}
        predictions={predictions}
        feedback={feedback}
        enabled
        multiSelect={multiSelect}
      />
    </div>,
  );
  const surface = container.querySelector("polygon")!;
  // The real grid stops pointerdown from bubbling.
  surface.addEventListener("pointerdown", (e) => e.stopPropagation());
  vi.mocked(feedback.select).mockClear();
  return { surface, feedback, map };
};

describe("FeatureFeedbackLayer", () => {
  it("selects the prediction under a click on the grid surface", () => {
    const { surface, feedback } = setup(4);
    pointerDown(surface, 10, 10);
    fireEvent.click(surface, { clientX: 11, clientY: 10 });
    expect(feedback.select).toHaveBeenCalledWith(4);
  });

  it("clears the selection when clicking empty map", () => {
    const { surface, feedback } = setup(undefined);
    pointerDown(surface, 10, 10);
    fireEvent.click(surface, { clientX: 10, clientY: 10 });
    expect(feedback.select).toHaveBeenCalledWith(null);
  });

  it("ignores the click that ends a drag", () => {
    const { surface, feedback } = setup(4);
    pointerDown(surface, 10, 10);
    fireEvent.click(surface, { clientX: 60, clientY: 10 });
    expect(feedback.select).not.toHaveBeenCalled();
  });

  it.each([
    ["Ctrl", { ctrlKey: true }],
    ["Cmd", { metaKey: true }],
  ])("%s+click toggles the feature in Advanced mode", (_, keys) => {
    const { surface, feedback } = setup(4, true);
    pointerDown(surface, 10, 10);
    fireEvent.click(surface, { clientX: 10, clientY: 10, ...keys });
    expect(feedback.addToSelection).toHaveBeenCalledWith([4], true);
    expect(feedback.select).not.toHaveBeenCalled();
  });

  it("treats Ctrl+click as a plain click outside Advanced mode", () => {
    const { surface, feedback } = setup(4);
    pointerDown(surface, 10, 10);
    fireEvent.click(surface, { clientX: 10, clientY: 10, ctrlKey: true });
    expect(feedback.select).toHaveBeenCalledWith(4);
    expect(feedback.addToSelection).not.toHaveBeenCalled();
  });

  it("turns the Shift+drag box into a selection only in Advanced mode", () => {
    const basic = setup(4);
    expect(boxSelectHandlers.has(basic.map)).toBe(false);

    const { map, feedback } = setup(4, true);
    boxSelectHandlers.get(map)?.([
      { x: 0, y: 0 },
      { x: 50, y: 50 },
    ] as never);
    expect(map.queryRenderedFeatures).toHaveBeenCalledWith(
      [
        { x: 0, y: 0 },
        { x: 50, y: 50 },
      ],
      expect.anything(),
    );
    expect(feedback.addToSelection).toHaveBeenCalledWith([4]);
  });

  it("adds the feature under a Shift+click, which MapLibre ends as a box cancel", () => {
    const { map, feedback } = setup(4, true);
    handlers.boxzoomcancel({
      originalEvent: new MouseEvent("mouseup", { clientX: 10, clientY: 10 }),
    });
    expect(map.queryRenderedFeatures).toHaveBeenCalledWith(
      [10, 10],
      expect.anything(),
    );
    expect(feedback.addToSelection).toHaveBeenCalledWith([4]);
  });

  it("ignores a box cancelled with Escape", () => {
    const { feedback } = setup(4, true);
    handlers.boxzoomcancel({
      originalEvent: new KeyboardEvent("keydown", { key: "Escape" }),
    });
    expect(feedback.addToSelection).not.toHaveBeenCalled();
  });

  it("moves the marks back above prediction layers added after them", () => {
    const { map } = setup(4);
    let order: string[] = [];
    Object.assign(map, {
      getLayersOrder: () => order,
      moveLayer: vi.fn((id: string) => {
        order = [...order.filter((layer) => layer !== id), id];
      }),
    });

    // Tile boundaries keep themselves last; the marks must not fight them.
    order = [
      "try-fair-predictions-fill",
      "try-fair-feature-feedback-fill",
      "try-fair-feature-feedback-line",
      "tile-boundaries",
    ];
    handlers.styledata({});
    expect(map.moveLayer).not.toHaveBeenCalled();

    order = [
      "try-fair-feature-feedback-fill",
      "try-fair-feature-feedback-line",
      "try-fair-predictions-fill",
    ];
    handlers.styledata({});
    expect(order.slice(-2)).toEqual([
      "try-fair-feature-feedback-fill",
      "try-fair-feature-feedback-line",
    ]);
  });
});

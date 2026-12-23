import { fireEvent, render } from "@testing-library/react";
import { createRef } from "react";
import type { Map } from "maplibre-gl";
import { describe, expect, it, vi } from "vitest";
import { boxSelectHandlers } from "@/components/map/setups/setup-maplibre";
import {
  FeatureFeedbackLayer,
  FeatureFeedbackOverlay,
  feedbackPaint,
} from "@/features/feedback/components/feature-feedback-layer";
import type { PredictionClassStyle } from "@/features/try-fair/utils/prediction-classes";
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
    setPaintProperty: vi.fn(),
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

describe("FeatureFeedbackLayer paint", () => {
  const style: PredictionClassStyle = {
    property: "damage_class",
    classes: [
      { value: 3, label: "Destroyed", color: "#e53935", nodata: false },
    ],
    colored: true,
    variables: [],
  };
  const renderLayer = (map: Map, classStyle: PredictionClassStyle | null) => (
    <FeatureFeedbackLayer
      map={map}
      containerRef={createRef<HTMLDivElement>()}
      predictions={predictions}
      feedback={makeFeedback()}
      enabled
      classStyle={classStyle}
    />
  );

  it("draws the layers with the paint of colour-coded classes", () => {
    const map = makeMap(undefined);
    render(renderLayer(map, style));
    expect(map.addLayer).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "line",
        paint: feedbackPaint(style).line,
      }),
    );
    expect(map.setPaintProperty).toHaveBeenCalledWith(
      "try-fair-feature-feedback-line",
      "line-width",
      3,
    );
  });

  it("repaints when the class style turns colour-coded", () => {
    const map = makeMap(undefined);
    const { rerender } = render(renderLayer(map, null));
    vi.mocked(map.setPaintProperty).mockClear();
    rerender(renderLayer(map, style));
    expect(map.setPaintProperty).toHaveBeenCalledWith(
      "try-fair-feature-feedback-fill",
      "fill-opacity",
      feedbackPaint(style).fill["fill-opacity"],
    );
    expect(map.setPaintProperty).toHaveBeenCalledWith(
      "try-fair-feature-feedback-line",
      "line-width",
      3,
    );
  });
});

describe("FeatureFeedbackOverlay", () => {
  const overlayLayerIds = (map: Map) =>
    vi.mocked(map.addLayer).mock.calls.map(([layer]) => layer.id);

  it("draws the marks on the map it is given", () => {
    const map = makeMap(undefined);
    render(
      <FeatureFeedbackOverlay
        map={map}
        predictions={predictions}
        feedback={makeFeedback()}
        enabled
      />,
    );
    expect(map.addSource).toHaveBeenCalledWith(
      "try-fair-feature-feedback",
      expect.anything(),
    );
    expect(overlayLayerIds(map)).toEqual([
      "try-fair-feature-feedback-fill",
      "try-fair-feature-feedback-line",
    ]);
  });

  it("draws the marks once the map loads", () => {
    const feedback = makeFeedback();
    const { rerender } = render(
      <FeatureFeedbackOverlay
        map={null}
        predictions={predictions}
        feedback={feedback}
        enabled
      />,
    );
    const map = makeMap(undefined);
    rerender(
      <FeatureFeedbackOverlay
        map={map}
        predictions={predictions}
        feedback={feedback}
        enabled
      />,
    );
    expect(overlayLayerIds(map)).toEqual([
      "try-fair-feature-feedback-fill",
      "try-fair-feature-feedback-line",
    ]);
  });
});

describe("feedbackPaint", () => {
  const status = (selected: unknown, valid: unknown, invalid: unknown) => [
    "match",
    ["get", "status"],
    "valid",
    valid,
    "invalid",
    invalid,
    selected,
  ];

  it("marks by hue when classes are not colour-coded", () => {
    expect(feedbackPaint(null)).toEqual({
      fill: {
        "fill-color": status("#FFFF00", "#23C16B", "#D63F40"),
        "fill-opacity": 0.25,
      },
      line: {
        "line-color": [
          "case",
          ["boolean", ["get", "selected"], false],
          "#FFFF00",
          status("#FFFF00", "#23C16B", "#D63F40"),
        ],
        "line-width": 2,
      },
    });
  });

  it("marks by strength over colour-coded classes", () => {
    const style: PredictionClassStyle = {
      property: "damage_class",
      classes: [
        { value: 1, label: "Minor damage", color: "#fdd835", nodata: false },
        { value: 3, label: "Destroyed", color: "#e53935", nodata: false },
      ],
      colored: true,
      variables: [],
    };
    const classColor = [
      "match",
      ["get", "damage_class"],
      1,
      "#fdd835",
      3,
      "#e53935",
      "#A243DC",
    ];
    expect(feedbackPaint(style)).toEqual({
      fill: {
        "fill-color": status(classColor, classColor, "#A6A6A6"),
        "fill-opacity": status(0, 0.6, 0.7),
      },
      line: {
        "line-color": [
          "case",
          ["boolean", ["get", "selected"], false],
          "#00FFFF",
          status("#00FFFF", classColor, "#A6A6A6"),
        ],
        "line-width": 3,
      },
    });
  });
});

describe("feedbackPaint over a no-data class", () => {
  it("outlines accepted no-data features in white, other classes in their colour", () => {
    const style: PredictionClassStyle = {
      property: "damage_class",
      classes: [
        { value: 3, label: "Destroyed", color: "#e53935", nodata: false },
        { value: -1, label: "No data", color: "#9e9e9e", nodata: true },
      ],
      colored: true,
      variables: [],
    };
    const classColor = [
      "match",
      ["get", "damage_class"],
      3,
      "#e53935",
      -1,
      "#9e9e9e",
      "#A243DC",
    ];
    const lineColor = feedbackPaint(style).line["line-color"] as unknown[];
    expect((lineColor[3] as unknown[])[3]).toEqual([
      "match",
      ["get", "damage_class"],
      [-1],
      "#FFFFFF",
      classColor,
    ]);
  });
});

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TryFairMapOutputType } from "@/enums/try-fair";
import { TryFairSwipe } from "@/features/try-fair/components/map/try-fair-swipe";

type FakeMap = {
  options: { style: { sources: { pre: { tiles?: string[]; url?: string } } } };
  handlers: Record<string, () => void>;
  once: ReturnType<typeof vi.fn>;
  jumpTo: ReturnType<typeof vi.fn>;
  remove: ReturnType<typeof vi.fn>;
  setLayoutProperty: ReturnType<typeof vi.fn>;
};

const createdMaps: FakeMap[] = [];
const layerMapProps: unknown[] = [];

vi.mock("maplibre-gl", () => ({
  Map: vi.fn().mockImplementation(function (this: FakeMap, options) {
    this.options = options;
    this.handlers = {};
    this.once = vi.fn((event: string, handler: () => void) => {
      this.handlers[event] = handler;
    });
    this.jumpTo = vi.fn();
    this.remove = vi.fn();
    this.setLayoutProperty = vi.fn();
    Object.assign(this, {
      getStyle: () => ({
        layers: [{ id: "pre" }, { id: "predictions-fill" }],
      }),
      on: vi.fn(),
      off: vi.fn(),
    });
    createdMaps.push(this);
  }),
}));

vi.mock(
  "@/features/try-fair/components/map/try-fair-prediction-results",
  () => ({
    TryFairPredictionsLayer: ({ map }: { map: unknown }) => {
      layerMapProps.push(map);
      return null;
    },
  }),
);

const overlayProps: { map: unknown; enabled: boolean }[] = [];
vi.mock("@/features/feedback", () => ({
  FeatureFeedbackOverlay: (props: { map: unknown; enabled: boolean }) => {
    overlayProps.push(props);
    return null;
  },
}));

const mainMap = {
  getCenter: () => ({ lng: 85.37, lat: 28.26 }),
  getZoom: () => 18,
  getBearing: () => 0,
  getPitch: () => 0,
  getLayer: () => undefined,
  on: vi.fn(),
  off: vi.fn(),
} as never;

const renderSwipe = (preImageryUrl: string | null, map = mainMap) =>
  render(
    <TryFairSwipe
      map={map}
      preImageryUrl={preImageryUrl}
      predictions={null}
      predictionBBox={null}
      outputType={TryFairMapOutputType.POLYGON}
    />,
  );

describe("TryFairSwipe", () => {
  beforeEach(() => {
    createdMaps.length = 0;
    layerMapProps.length = 0;
    overlayProps.length = 0;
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
  });

  it("draws the underlay on the before map once that has loaded", () => {
    const underlay = vi.fn(() => null);
    render(
      <TryFairSwipe
        map={mainMap}
        preImageryUrl="https://tiles.example/{z}/{x}/{y}"
        predictions={null}
        predictionBBox={null}
        outputType={TryFairMapOutputType.POLYGON}
        underlay={underlay}
      />,
    );
    expect(underlay).toHaveBeenLastCalledWith(null);
    act(() => createdMaps[0].handlers.load());
    expect(underlay).toHaveBeenLastCalledWith(createdMaps[0]);
  });

  it("renders nothing and creates no map without pre imagery", () => {
    renderSwipe(null);

    expect(createdMaps).toHaveLength(0);
    expect(
      screen.queryByRole("slider", { name: /compare pre and post/i }),
    ).toBeNull();
  });

  it("hands the pre map to the predictions layer only after it loads", () => {
    renderSwipe("https://pre.example/{z}/{x}/{y}");

    expect(createdMaps).toHaveLength(1);
    expect(createdMaps[0].options.style.sources.pre.tiles).toEqual([
      "https://pre.example/{z}/{x}/{y}",
    ]);
    expect(layerMapProps[layerMapProps.length - 1]).toBeNull();

    act(() => createdMaps[0].handlers.load());

    expect(layerMapProps[layerMapProps.length - 1]).toBe(createdMaps[0]);
  });

  it("hides the before imagery and predictions when the Layers control hides them on the main map", () => {
    const hidden = new Set(["fAIr-tileservice-layer", "predictions-fill"]);
    const map = {
      ...(mainMap as object),
      getLayer: (id: string) => hidden.has(id),
      getLayoutProperty: (id: string) => (hidden.has(id) ? "none" : "visible"),
    } as never;
    renderSwipe("https://pre.example/{z}/{x}/{y}", map);
    act(() => createdMaps[0].handlers.load());

    expect(createdMaps[0].setLayoutProperty).toHaveBeenCalledWith(
      "pre",
      "visibility",
      "none",
    );
    expect(createdMaps[0].setLayoutProperty).toHaveBeenCalledWith(
      "predictions-fill",
      "visibility",
      "none",
    );
  });

  it("loads OpenAerialMap imagery through its TileJSON", () => {
    renderSwipe(
      "https://tiles.openaerialmap.org/690585b76415e43597ffd7ea/0/690585b76415e43597ffd7eb/{z}/{x}/{y}",
    );

    const source = createdMaps[0].options.style.sources.pre;
    expect(source.tiles).toBeUndefined();
    expect(source.url).toContain("tilejson.json");
    expect(source.url).toContain(
      "690585b76415e43597ffd7ea/0/690585b76415e43597ffd7eb.tif",
    );
  });

  it.each([
    ["TileJSON", "https://titiler.example/tilejson.json"],
    ["PMTiles", "pmtiles://https://files.example/imagery.pmtiles"],
  ])("loads %s imagery from its URL", (_format, url) => {
    renderSwipe(url);

    const source = createdMaps[0].options.style.sources.pre;
    expect(source.tiles).toBeUndefined();
    expect(source.url).toBe(url);
  });

  it("removes the old pre map when the imagery changes and on unmount", () => {
    const { rerender, unmount } = renderSwipe(
      "https://pre-a.example/{z}/{x}/{y}",
    );

    rerender(
      <TryFairSwipe
        map={mainMap}
        preImageryUrl="https://pre-b.example/{z}/{x}/{y}"
        predictions={null}
        predictionBBox={null}
        outputType={TryFairMapOutputType.POLYGON}
      />,
    );
    expect(createdMaps[0].remove).toHaveBeenCalledTimes(1);
    expect(createdMaps).toHaveLength(2);

    unmount();
    expect(createdMaps[1].remove).toHaveBeenCalledTimes(1);
  });

  it("moves the divider with the arrow keys within its bounds", () => {
    const { container } = renderSwipe("https://pre.example/{z}/{x}/{y}");
    const handle = screen.getByRole("slider", {
      name: /compare pre and post/i,
    });
    const clippedOverlay = () =>
      (container.firstElementChild as HTMLElement).style.clipPath;

    fireEvent.keyDown(handle, { key: "ArrowRight" });
    expect(clippedOverlay()).toBe("inset(0 45% 0 0)");
    expect(handle.getAttribute("aria-valuenow")).toBe("55");

    for (let press = 0; press < 20; press++) {
      fireEvent.keyDown(handle, { key: "ArrowLeft" });
    }
    expect(clippedOverlay()).toBe("inset(0 95% 0 0)");
  });

  it("stops the handle where the left label starts, clear of the side panel, also after a resize", () => {
    let width = 2000;
    let resized = () => {};
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(callback: () => void) {
          resized = callback;
        }
        observe() {
          resized();
        }
        disconnect() {}
      },
    );
    const rect = vi
      .spyOn(HTMLElement.prototype, "getBoundingClientRect")
      .mockImplementation(() => ({ left: 0, width }) as DOMRect);
    try {
      render(
        <TryFairSwipe
          map={mainMap}
          preImageryUrl="https://pre.example/{z}/{x}/{y}"
          predictions={null}
          predictionBBox={null}
          outputType={TryFairMapOutputType.POLYGON}
          labelInset={{ top: 20, left: 332 }}
        />,
      );
      const handle = screen.getByRole("slider", {
        name: /compare pre and post/i,
      });

      for (let press = 0; press < 20; press++) {
        fireEvent.keyDown(handle, { key: "ArrowLeft" });
      }
      expect(handle.getAttribute("aria-valuenow")).toBe("17");

      width = 1000;
      act(() => resized());
      expect(handle.getAttribute("aria-valuenow")).toBe("33");
      expect(handle.getAttribute("aria-valuemin")).toBe("33");
    } finally {
      rect.mockRestore();
    }
  });

  it("labels each side with the compared results", () => {
    render(
      <TryFairSwipe
        map={mainMap}
        preImageryUrl="https://base.example/{z}/{x}/{y}"
        predictions={null}
        predictionBBox={null}
        outputType={TryFairMapOutputType.POLYGON}
        labels={["Base model", "Fine-tuned"]}
      />,
    );

    expect(screen.getByText("Base model")).toBeInTheDocument();
    expect(screen.getByText("Fine-tuned")).toBeInTheDocument();
    expect(
      screen.getByRole("slider", {
        name: "Drag to compare Base model and Fine-tuned",
      }),
    ).toBeInTheDocument();
  });

  it("keeps each label in its top corner and clips it with its side of the divider", () => {
    renderSwipe("https://pre.example/{z}/{x}/{y}");
    const handle = screen.getByRole("slider", {
      name: /compare pre and post/i,
    });
    const leftSide = screen.getByText("Pre").parentElement as HTMLElement;
    const rightSide = screen.getByText("Post").parentElement as HTMLElement;

    for (let press = 0; press < 4; press++) {
      fireEvent.keyDown(handle, { key: "ArrowLeft" });
    }
    expect(handle.getAttribute("aria-valuenow")).toBe("30");
    expect(screen.getByText("Pre").style.left).toBe("12px");
    expect(screen.getByText("Post").style.top).toBe("60px");
    expect(leftSide.style.clipPath).toBe("inset(0 70% 0 0)");
    expect(rightSide.style.clipPath).toBe("inset(0 0 0 30%)");
  });

  it("places the labels at the inset it is given", () => {
    render(
      <TryFairSwipe
        map={mainMap}
        preImageryUrl="https://pre.example/{z}/{x}/{y}"
        predictions={null}
        predictionBBox={null}
        outputType={TryFairMapOutputType.POLYGON}
        labelInset={{ top: 20, left: 332 }}
      />,
    );

    expect(screen.getByText("Pre").style.left).toBe("332px");
    expect(screen.getByText("Post").style.top).toBe("20px");
  });
});

describe("TryFairSwipe marks", () => {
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
  });

  it("draws the marks on the pre map once it loads", () => {
    createdMaps.length = 0;
    overlayProps.length = 0;
    render(
      <TryFairSwipe
        map={mainMap}
        preImageryUrl="https://tiles.example.com/{z}/{x}/{y}.png"
        predictions={null}
        predictionBBox={null}
        outputType={TryFairMapOutputType.POLYGON}
        feedback={{} as never}
        canMark
      />,
    );
    act(() => createdMaps[0].handlers.load());
    const last = overlayProps[overlayProps.length - 1];
    expect(last.map).toBe(createdMaps[0]);
    expect(last.enabled).toBe(true);
  });

  it("draws no marks without feedback", () => {
    overlayProps.length = 0;
    renderSwipe("https://tiles.example.com/{z}/{x}/{y}.png");
    expect(overlayProps).toHaveLength(0);
  });
});

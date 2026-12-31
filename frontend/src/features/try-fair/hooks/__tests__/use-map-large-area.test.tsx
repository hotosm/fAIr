import bbox from "@turf/bbox";
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DrawingModes } from "@/enums";
import { useMapLargeArea } from "../use-map-large-area";
import type { BBOX } from "@/types";
import { resolveGeoJSONInputs } from "@/features/try-fair/api/model-input-sources";
import type { GeoJSONInput } from "@/features/try-fair/utils/model-inputs";

const mocks = vi.hoisted(() => ({
  map: {
    resize: vi.fn(),
    fitBounds: vi.fn(),
    on: vi.fn(),
    off: vi.fn(),
    getSource: vi.fn(),
    isSourceLoaded: vi.fn(() => true),
    getStyle: vi.fn(() => ({})),
    isStyleLoaded: vi.fn(() => true),
    setMinZoom: vi.fn(),
    addSource: vi.fn(),
    getLayer: vi.fn(),
    addLayer: vi.fn(),
  },
  draw: {
    getSnapshot: vi.fn(() => []),
    clear: vi.fn(),
    removeFeatures: vi.fn(),
    addFeatures: vi.fn(),
    on: vi.fn(),
    off: vi.fn(),
  },
  imagery: { selectedImagery: null, currentModelType: "demo" },
  submit: vi.fn(),
  warn: vi.fn(),
  submitting: false,
  parameterOverrides: {} as Record<string, string>,
  selectedModel: {
    id: "test",
    properties: { "mlm:input": [{ name: "post" }] },
  } as Record<string, unknown>,
  inputSources: {} as Record<string, unknown>,
}));
vi.mock("@/utils", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/utils")>()),
  showWarningToast: mocks.warn,
}));
vi.mock("@/hooks/use-map-instance", async () => {
  const { useState, useRef } = await import("react");
  return {
    useMapInstance: () => {
      const [drawingMode, setDrawingMode] = useState(DrawingModes.STATIC);
      const mapContainerRef = useRef(null);
      return {
        map: mocks.map,
        terraDraw: mocks.draw,
        drawingMode,
        setDrawingMode,
        mapContainerRef,
      };
    },
  };
});
vi.mock("@/features/try-fair/utils/start-mapping-store", () => ({
  useStartMappingStore: () => mocks.imagery,
}));
vi.mock("@/features/try-fair/hooks/use-try-fair-params", () => ({
  useTryFairParams: () => ({
    modelId: "test",
    resolution: 17,
    confidence: 50,
    selectedModel: mocks.selectedModel,
    inputSources: mocks.inputSources,
    inferenceParams: [
      {
        key: "label_style",
        value: "",
        spec: { key: "label_style", type: "str", default: "" },
      },
    ],
    parameterOverrides: mocks.parameterOverrides,
    inputImagery: {},
  }),
}));
vi.mock("@/features/try-fair/api/map-large-area", () => ({
  useSubmitMapLargeArea: () => ({
    mutate: mocks.submit,
    isPending: mocks.submitting,
  }),
}));
vi.mock(
  "@/features/try-fair/api/model-input-sources",
  async (importOriginal) => {
    const actual =
      await importOriginal<
        typeof import("@/features/try-fair/api/model-input-sources")
      >();
    return {
      ...actual,
      resolveGeoJSONInputs: vi.fn(actual.resolveGeoJSONInputs),
    };
  },
);

const bounds: BBOX = [0, 0, 0.001, 0.001];
const options = {
  imageryBounds: bounds,
  tileServerURL: "https://example.com/{z}/{x}/{y}.png",
  onSubmit: vi.fn(),
  closeDialog: vi.fn(),
};
beforeEach(() => {
  vi.clearAllMocks();
  mocks.map.getSource.mockReset();
  mocks.map.isStyleLoaded.mockReturnValue(true);
});
afterEach(cleanup);

describe("cached area modal lifecycle", () => {
  it("clears the displayed polygon when switching to drawing even while imagery is loading", () => {
    const setData = vi.fn();
    mocks.map.getSource.mockImplementation((id: string) =>
      id === "large-area-aoi-source" ? { setData } : undefined,
    );
    const { result, rerender } = renderHook(
      ({ isOpened }) => useMapLargeArea({ ...options, isOpened }),
      { initialProps: { isOpened: true } },
    );
    act(() => result.current.handleTabChange("whole"));
    expect(setData.mock.lastCall?.[0].features).toHaveLength(1);
    mocks.map.isStyleLoaded.mockReturnValue(false);
    act(() => result.current.handleTabChange("draw"));
    expect(setData).toHaveBeenLastCalledWith({
      type: "FeatureCollection",
      features: [],
    });
    rerender({ isOpened: true });
    expect(result.current.selectedAOI).toBeNull();
    expect(setData).toHaveBeenLastCalledWith({
      type: "FeatureCollection",
      features: [],
    });
  });

  it("resets the form and AOI when closed, and enables drawing again on reopen", () => {
    const { result, rerender } = renderHook(
      ({ isOpened }) => useMapLargeArea({ ...options, isOpened }),
      { initialProps: { isOpened: true } },
    );
    act(() => {
      result.current.setDescription("Old request");
      result.current.handleTabChange("whole");
    });
    expect(result.current.selectedAOI).not.toBeNull();
    rerender({ isOpened: false });
    expect(result.current.description).toBe("");
    expect(result.current.selectedAOI).toBeNull();
    expect(result.current.activeTab).toBe("draw");
    expect(result.current.drawingMode).toBe(DrawingModes.STATIC);
    expect(mocks.draw.clear).toHaveBeenCalled();
    rerender({ isOpened: true });
    expect(result.current.drawingMode).toBe(DrawingModes.POLYGON);
    expect(result.current.description).toBe("");
  });

  it("opens on an area dropped on the custom imagery, which the user can replace", () => {
    const feature = {
      type: "Feature" as const,
      properties: {},
      geometry: {
        type: "Polygon" as const,
        coordinates: [
          [
            [0.1, 0.1],
            [0.2, 0.1],
            [0.2, 0.2],
            [0.1, 0.1],
          ],
        ],
      },
    };
    const { result } = renderHook(() =>
      useMapLargeArea({
        ...options,
        isOpened: true,
        initialArea: { feature, fileName: "area.geojson" },
      }),
    );
    expect(result.current.activeTab).toBe("upload");
    expect(result.current.uploadedFileName).toBe("area.geojson");
    expect(result.current.selectedAOI).toBe(feature);
    expect(result.current.drawingMode).toBe(DrawingModes.STATIC);
    act(() => result.current.handleTabChange("draw"));
    expect(result.current.selectedAOI).toBeNull();
    expect(result.current.drawingMode).toBe(DrawingModes.POLYGON);
  });

  it("does not intercept Escape while hidden", () => {
    const { rerender } = renderHook(
      ({ isOpened }) => useMapLargeArea({ ...options, isOpened }),
      { initialProps: { isOpened: true } },
    );
    const drawingEscape = new KeyboardEvent("keydown", {
      key: "Escape",
      cancelable: true,
    });
    act(() => {
      window.dispatchEvent(drawingEscape);
    });
    expect(drawingEscape.defaultPrevented).toBe(true);
    rerender({ isOpened: false });
    const hiddenEscape = new KeyboardEvent("keydown", {
      key: "Escape",
      cancelable: true,
    });
    window.dispatchEvent(hiddenEscape);
    expect(hiddenEscape.defaultPrevented).toBe(false);
  });

  it("opens on the main map's view, without Whole imagery, when the imagery's extent is unknown", () => {
    const view: BBOX = [85.5, 27.6, 85.53, 27.64];
    const { result } = renderHook(() =>
      useMapLargeArea({
        ...options,
        isOpened: true,
        imageryBounds: null,
        viewBounds: view,
      }),
    );
    expect(mocks.map.fitBounds).toHaveBeenLastCalledWith(
      view,
      expect.objectContaining({ duration: 0 }),
    );
    expect(result.current.hasImageryExtent).toBe(false);
    expect(result.current.isWholeAreaDisabled).toBe(true);
  });

  it("frames changed imagery immediately on reopening", () => {
    const { rerender } = renderHook(
      ({ isOpened, imageryBounds }) =>
        useMapLargeArea({ ...options, isOpened, imageryBounds }),
      { initialProps: { isOpened: true, imageryBounds: bounds } },
    );
    expect(mocks.map.fitBounds).toHaveBeenLastCalledWith(
      bounds,
      expect.objectContaining({ duration: 0 }),
    );
    rerender({ isOpened: false, imageryBounds: bounds });
    mocks.map.fitBounds.mockClear();
    const nextBounds: BBOX = [1, 1, 1.001, 1.001];
    rerender({ isOpened: false, imageryBounds: nextBounds });
    expect(mocks.map.fitBounds).not.toHaveBeenCalled();
    rerender({ isOpened: true, imageryBounds: nextBounds });
    expect(mocks.map.fitBounds).toHaveBeenLastCalledWith(
      nextBounds,
      expect.objectContaining({ duration: 0 }),
    );
  });

  it.each([
    [{}, ""],
    [{ label_style: "outline" }, "outline"],
  ])(
    "sends the applied zoom and each parameter's override, else its default (%o)",
    async (overrides, labelStyle) => {
      mocks.parameterOverrides = overrides;
      const { result } = renderHook(() =>
        useMapLargeArea({ ...options, isOpened: true }),
      );
      act(() => {
        result.current.setDescription("Damage after the flood");
        result.current.handleTabChange("whole");
      });
      await act(async () => {
        await result.current.handleSubmit();
      });
      const payload = mocks.submit.mock.calls[0][0];
      expect(payload.params.label_style).toBe(labelStyle);
      expect(payload.zoom).toBe(17);
    },
  );

  it("sends the URL of each GeoJSON input from its chosen source", async () => {
    mocks.selectedModel = {
      id: "test",
      properties: {
        "mlm:input": [{ name: "post" }],
        keywords: ["polygon"],
        "mlm:hyperparameters": { "inference.buildings_geojson_uri": "" },
        "fair:hyperparameters_spec": [
          { key: "buildings_geojson_uri", type: "str", default: "" },
        ],
      },
    };
    mocks.inputSources = {
      buildings_geojson_uri: {
        source: "link",
        url: "https://example.com/linked.geojson",
      },
    };
    const { result } = renderHook(() =>
      useMapLargeArea({ ...options, isOpened: true }),
    );
    act(() => {
      result.current.setDescription("Damage after the flood");
      result.current.handleTabChange("whole");
    });
    await act(async () => {
      await result.current.handleSubmit();
    });
    expect(mocks.submit.mock.calls[0][0].params.buildings_geojson_uri).toBe(
      "https://example.com/linked.geojson",
    );
  });

  it("says which input it is fetching, then that it is submitting", async () => {
    let fetched: () => void = () => {};
    vi.mocked(resolveGeoJSONInputs).mockImplementationOnce(
      (_inputs, _sources, _bbox, _signal, onFetch) =>
        new Promise((resolve) => {
          const input = { label: "Building footprints" } as GeoJSONInput;
          onFetch?.(input, false);
          fetched = () => {
            onFetch?.(input, true);
            resolve({});
          };
        }),
    );
    const { result, rerender } = renderHook(() =>
      useMapLargeArea({ ...options, isOpened: true }),
    );
    act(() => {
      result.current.setDescription("Damage after the flood");
      result.current.handleTabChange("whole");
    });
    expect(result.current.submitStage).toBeNull();

    let submitted: Promise<void> = Promise.resolve();
    act(() => {
      submitted = result.current.handleSubmit();
    });
    expect(result.current.submitStage).toBe("Fetching building footprints");

    await act(async () => {
      fetched();
      await submitted;
    });
    expect(mocks.submit).toHaveBeenCalled();
    mocks.submitting = true;
    rerender();
    expect(result.current.submitStage).toBe("Sending");
    mocks.submitting = false;
  });

  it("drops a submit still fetching its inputs when the dialog closes", async () => {
    let fetched: () => void = () => {};
    let fetchSignal: AbortSignal | undefined;
    vi.mocked(resolveGeoJSONInputs).mockImplementationOnce(
      (_inputs, _sources, _bbox, signal) =>
        new Promise((resolve) => {
          fetchSignal = signal;
          fetched = () => resolve({});
        }),
    );
    const { result, rerender } = renderHook(
      ({ isOpened }) => useMapLargeArea({ ...options, isOpened }),
      { initialProps: { isOpened: true } },
    );
    act(() => {
      result.current.setDescription("Damage after the flood");
      result.current.handleTabChange("whole");
    });
    let submitted: Promise<void> = Promise.resolve();
    act(() => {
      submitted = result.current.handleSubmit();
    });

    rerender({ isOpened: false });
    await act(async () => {
      fetched();
      await submitted;
    });

    expect(fetchSignal?.aborted).toBe(true);
    expect(mocks.submit).not.toHaveBeenCalled();
  });
});

describe("Whole imagery outline", () => {
  const footprint: GeoJSON.MultiPolygon = {
    type: "MultiPolygon",
    coordinates: [
      [
        [
          [0, 0],
          [0.0005, 0],
          [0.0005, 0.0005],
          [0, 0],
        ],
      ],
    ],
  };
  beforeEach(() => {
    mocks.selectedModel = {
      id: "test",
      properties: { "mlm:input": [{ name: "post" }] },
    };
    mocks.inputSources = {};
    mocks.parameterOverrides = {};
  });

  const submitWhole = async (imageryFootprint: GeoJSON.MultiPolygon | null) => {
    const { result, rerender } = renderHook(
      ({ outline }) =>
        useMapLargeArea({
          ...options,
          isOpened: true,
          imageryFootprint: outline,
        }),
      { initialProps: { outline: null as GeoJSON.MultiPolygon | null } },
    );
    act(() => {
      result.current.setDescription("Whole image");
      result.current.handleTabChange("whole");
    });
    rerender({ outline: imageryFootprint });
    await act(async () => {
      await result.current.handleSubmit();
    });
    return mocks.submit.mock.calls[0][0];
  };

  it("sends the imagery's bbox while it has no outline", async () => {
    const payload = await submitWhole(null);
    expect(payload.bbox).toEqual([0, 0, 0.001, 0.001]);
    expect(payload.geometry).toBeUndefined();
  });

  it("sends the outline in place of the bbox once it arrives", async () => {
    const payload = await submitWhole(footprint);
    expect(payload.geometry).toEqual(footprint);
    expect(payload.bbox).toBeUndefined();
  });

  const submitUpload = async (min: number, max: number) => {
    const feature = {
      type: "Feature" as const,
      properties: {},
      geometry: {
        type: "Polygon" as const,
        coordinates: [
          [
            [min, min],
            [max, min],
            [max, max],
            [min, max],
            [min, min],
          ],
        ],
      },
    };
    const { result } = renderHook(() =>
      useMapLargeArea({
        ...options,
        isOpened: true,
        imageryFootprint: footprint,
        initialArea: { feature, fileName: "area.geojson" },
      }),
    );
    act(() => result.current.setDescription("Uploaded area"));
    await act(async () => {
      await result.current.handleSubmit();
    });
  };

  it("cuts an uploaded area to the imagery outline, and fetches inputs for that part", async () => {
    await submitUpload(0.00025, 0.001);
    const clipped = [0.00025, 0.00025, 0.0005, 0.0005];
    expect(bbox(mocks.submit.mock.calls[0][0].geometry)).toEqual(clipped);
    expect(vi.mocked(resolveGeoJSONInputs).mock.calls[0][2]).toEqual(clipped);
  });

  it("doesn't send an area that lies off the imagery", async () => {
    await submitUpload(0.002, 0.003);
    expect(mocks.submit).not.toHaveBeenCalled();
    expect(mocks.warn).toHaveBeenCalledWith(
      "The area is outside the imagery. Choose an area on it.",
    );
  });

  it("counts the tiles and area of the part of an upload that lies on the imagery", () => {
    const feature = {
      type: "Feature" as const,
      properties: {},
      geometry: {
        type: "Polygon" as const,
        coordinates: [
          [
            [0.00025, 0.00025],
            [2, 0.00025],
            [2, 2],
            [0.00025, 2],
            [0.00025, 0.00025],
          ],
        ],
      },
    };
    const { result } = renderHook(() =>
      useMapLargeArea({
        ...options,
        isOpened: true,
        imageryFootprint: footprint,
        initialArea: { feature, fileName: "area.geojson" },
      }),
    );
    expect(result.current.selectedTileCount).toBe(1);
    expect(result.current.selectedSquareMeters).toBeCloseTo(385, -1);
  });

  it("refuses an uploaded file over the tile limit and says why", async () => {
    const wide = { ...options, imageryBounds: [0, 0, 10, 10] as BBOX };
    const { result } = renderHook(() =>
      useMapLargeArea({ ...wide, isOpened: true }),
    );
    const file = {
      name: "big.geojson",
      text: async () =>
        JSON.stringify({
          type: "Polygon",
          coordinates: [
            [
              [0, 0],
              [1, 0],
              [1, 1],
              [0, 1],
              [0, 0],
            ],
          ],
        }),
    };
    await act(async () => {
      await result.current.handleFileChange({
        target: { files: [file] },
      } as unknown as React.ChangeEvent<HTMLInputElement>);
    });
    expect(result.current.selectedAOI).toBeNull();
    expect(mocks.warn).toHaveBeenCalledWith(
      expect.stringMatching(
        /^The area covers [\d,]+ tiles at zoom 17, more than the 50,000-tile limit\. Upload a smaller area or lower the resolution\.$/,
      ),
    );
  });

  it("allows Whole imagery when the bbox is too large but the imagery inside is not", () => {
    const wide = { ...options, imageryBounds: [0, 0, 10, 10] as BBOX };
    const { result, rerender } = renderHook(
      ({ outline }) =>
        useMapLargeArea({ ...wide, isOpened: true, imageryFootprint: outline }),
      { initialProps: { outline: null as GeoJSON.MultiPolygon | null } },
    );
    expect(result.current.isWholeAreaDisabled).toBe(true);
    rerender({ outline: footprint });
    expect(result.current.isWholeAreaDisabled).toBe(false);
  });
});

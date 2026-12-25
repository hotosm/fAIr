import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import {
  QueryClient,
  QueryClientProvider,
  onlineManager,
} from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PropsWithChildren } from "react";
import {
  useFairPredict,
  type PredictResult,
} from "@/features/try-fair/hooks/use-fair-predict";
import {
  runPredict,
  waitForModel,
  type BaseModelStacItem,
} from "@/features/try-fair/api/stac";
import { TryFairResolution } from "@/enums";
import { resolveGeoJSONInputs } from "@/features/try-fair/api/model-input-sources";
import type { GeoJSONInput } from "@/features/try-fair/utils/model-inputs";

vi.mock("@/features/try-fair/api/stac", () => ({
  runPredict: vi.fn(),
  waitForModel: vi.fn(),
}));
vi.mock("@/features/try-fair/api/model-input-sources", () => ({
  resolveGeoJSONInputs: vi.fn(),
}));

const saved: PredictResult = {
  predictions: {
    type: "FeatureCollection",
    features: [
      {
        type: "Feature",
        geometry: { type: "Point", coordinates: [85.51, 27.61] },
        properties: { confidence: 0.9 },
      },
    ],
  },
  bbox: [85.5, 27.6, 85.52, 27.63],
  gridZoom: 19,
  modelId: "buildings",
  imageUri: "https://example.com/{z}/{x}/{y}.png",
  inputImagery: { image: "https://example.com/{z}/{x}/{y}.png" },
  resolution: TryFairResolution.LOW,
  params: { confidence_threshold: 0.7 },
};

const wrapper = () => {
  const client = new QueryClient({
    defaultOptions: { mutations: { retry: false } },
  });
  return ({ children }: PropsWithChildren) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
};

describe("saved prediction results", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(resolveGeoJSONInputs).mockResolvedValue({});
  });
  afterEach(cleanup);

  it("restores predictions, bounds, and grid zoom without running prediction", () => {
    const { result } = renderHook(() => useFairPredict(saved), {
      wrapper: wrapper(),
    });
    expect(result.current.predictions).toEqual(saved.predictions);
    expect(result.current.predictionBBox).toEqual(saved.bbox);
    expect(result.current.predictionGridZoom).toBe(19);
    expect(runPredict).not.toHaveBeenCalled();
  });

  it("replaces the visible result when restoring history without submitting inference", () => {
    const { result } = renderHook(() => useFairPredict(saved), {
      wrapper: wrapper(),
    });
    const other: PredictResult = {
      ...saved,
      modelId: "trees",
      predictions: { type: "FeatureCollection", features: [] },
    };
    act(() => result.current.restoreResult(other));
    expect(result.current.result).toEqual(other);
    expect(result.current.predictions?.features).toHaveLength(0);
    act(() => result.current.restoreResult(saved));
    expect(result.current.result).toEqual(saved);
    expect(runPredict).not.toHaveBeenCalled();
  });

  it("does not resurrect saved results after imagery or model selection clears them", () => {
    const { result, rerender } = renderHook(() => useFairPredict(saved), {
      wrapper: wrapper(),
    });
    act(() => result.current.clearPredictions());
    rerender();
    expect(result.current.result).toBeNull();
    expect(result.current.predictions).toBeNull();
  });

  it("stores successful results with the inputs used to produce them", async () => {
    vi.mocked(runPredict).mockResolvedValue(saved.predictions);
    const model = {
      id: "buildings",
      properties: { "mlm:input": [{ name: "image" }] },
      assets: {
        "mlm:inference-endpoint": { href: "https://example.com/predict" },
      },
    } as unknown as BaseModelStacItem;
    const { result } = renderHook(() => useFairPredict(), {
      wrapper: wrapper(),
    });
    act(() =>
      result.current.predict({
        model,
        modelUri: "model.onnx",
        imageUri: saved.imageUri,
        bbox: saved.bbox,
        gridZoom: saved.gridZoom,
        resolution: saved.resolution,
        params: saved.params,
      }),
    );
    await waitFor(() => expect(result.current.result).toEqual(saved));
    expect(runPredict).toHaveBeenCalledWith(
      "https://example.com/predict",
      expect.objectContaining({ imagery: { image: saved.imageUri } }),
      expect.any(AbortSignal),
    );
  });

  it("keeps the imagery of every input, the preview's pre imagery included", async () => {
    vi.mocked(runPredict).mockResolvedValue(saved.predictions);
    const model = {
      id: "damage",
      properties: {
        "mlm:input": [{ name: "post" }, { name: "pre" }],
        "fair:preview": {
          imagery: { url: saved.imageUri },
          pre_imagery: { url: "https://example.com/pre/{z}/{x}/{y}" },
        },
      },
      assets: {
        "mlm:inference-endpoint": { href: "https://example.com/predict" },
      },
    } as unknown as BaseModelStacItem;
    const { result } = renderHook(() => useFairPredict(), {
      wrapper: wrapper(),
    });
    act(() =>
      result.current.predict({
        model,
        modelUri: "model.onnx",
        imageUri: saved.imageUri,
        inputImagery: {},
        bbox: saved.bbox,
        gridZoom: saved.gridZoom,
        resolution: saved.resolution,
        params: saved.params,
      }),
    );
    await waitFor(() =>
      expect(result.current.result?.inputImagery).toEqual({
        post: saved.imageUri,
        pre: "https://example.com/pre/{z}/{x}/{y}",
      }),
    );
  });

  it("wakes the model first, then sends the prediction", async () => {
    let modelAwake: () => void = () => {};
    vi.mocked(waitForModel).mockReturnValue(
      new Promise<void>((resolve) => {
        modelAwake = resolve;
      }),
    );
    vi.mocked(runPredict).mockResolvedValue(saved.predictions);
    const model = {
      id: "buildings",
      properties: { "mlm:input": [{ name: "image" }] },
      assets: {
        "mlm:inference-endpoint": { href: "https://example.com/predict" },
      },
    } as unknown as BaseModelStacItem;
    const { result } = renderHook(() => useFairPredict(), {
      wrapper: wrapper(),
    });

    act(() =>
      result.current.predict({
        model,
        modelUri: "model.onnx",
        imageUri: saved.imageUri,
        bbox: saved.bbox,
        gridZoom: saved.gridZoom,
        resolution: saved.resolution,
        params: saved.params,
      }),
    );
    await waitFor(() => expect(waitForModel).toHaveBeenCalled());
    expect(runPredict).not.toHaveBeenCalled();

    let finishPrediction: (value: GeoJSON.FeatureCollection) => void = () => {};
    vi.mocked(runPredict).mockReturnValue(
      new Promise((resolve) => {
        finishPrediction = resolve;
      }),
    );
    act(() => modelAwake());
    await waitFor(() => expect(runPredict).toHaveBeenCalled());
    act(() => finishPrediction(saved.predictions));
    await waitFor(() => expect(result.current.result).toEqual(saved));
    expect(waitForModel).toHaveBeenCalledWith(
      "https://example.com/predict",
      expect.any(AbortSignal),
    );
  });

  it("sends no prediction when the user stops while the model is waking", async () => {
    vi.mocked(waitForModel).mockImplementation(
      (_endpoint, signal) =>
        new Promise<void>((_resolve, reject) => {
          signal?.addEventListener("abort", () =>
            reject(new Error("canceled")),
          );
        }),
    );
    const model = {
      id: "buildings",
      properties: { "mlm:input": [{ name: "image" }] },
      assets: {
        "mlm:inference-endpoint": { href: "https://example.com/predict" },
      },
    } as unknown as BaseModelStacItem;
    const { result } = renderHook(() => useFairPredict(), {
      wrapper: wrapper(),
    });

    act(() =>
      result.current.predict({
        model,
        modelUri: "model.onnx",
        imageUri: saved.imageUri,
        bbox: saved.bbox,
        gridZoom: saved.gridZoom,
        resolution: saved.resolution,
        params: saved.params,
      }),
    );
    await waitFor(() => expect(waitForModel).toHaveBeenCalled());
    act(() => result.current.cancelPrediction());

    await waitFor(() => expect(result.current.isPredicting).toBe(false));
    expect(runPredict).not.toHaveBeenCalled();
  });

  it("keeps a stopped run's late result off the map once cleared", async () => {
    vi.mocked(waitForModel).mockResolvedValue();
    let finishRun: () => void = () => {};
    vi.mocked(runPredict).mockImplementation(
      (_endpoint, _body, signal) =>
        new Promise((resolve, reject) => {
          signal?.addEventListener("abort", () =>
            reject(new Error("canceled")),
          );
          finishRun = () => resolve(saved.predictions);
        }),
    );
    const model = {
      id: "buildings",
      properties: { "mlm:input": [{ name: "image" }] },
      assets: {
        "mlm:inference-endpoint": { href: "https://example.com/predict" },
      },
    } as unknown as BaseModelStacItem;
    const { result } = renderHook(() => useFairPredict(), {
      wrapper: wrapper(),
    });

    act(() =>
      result.current.predict({
        model,
        modelUri: "model.onnx",
        imageUri: saved.imageUri,
        bbox: saved.bbox,
        gridZoom: saved.gridZoom,
        resolution: saved.resolution,
        params: saved.params,
      }),
    );
    await waitFor(() => expect(runPredict).toHaveBeenCalled());
    act(() => {
      result.current.cancelPrediction();
      result.current.clearPredictions();
    });
    await act(async () => finishRun());

    expect(result.current.result).toBeNull();
  });

  it("keeps a run started offline off the map once stopped and cleared", async () => {
    vi.mocked(waitForModel).mockResolvedValue();
    let finishRun: () => void = () => {};
    vi.mocked(runPredict).mockImplementation(
      (_endpoint, _body, signal) =>
        new Promise((resolve, reject) => {
          signal?.addEventListener("abort", () =>
            reject(new Error("canceled")),
          );
          finishRun = () => resolve(saved.predictions);
        }),
    );
    const model = {
      id: "buildings",
      properties: { "mlm:input": [{ name: "image" }] },
      assets: {
        "mlm:inference-endpoint": { href: "https://example.com/predict" },
      },
    } as unknown as BaseModelStacItem;
    const { result } = renderHook(() => useFairPredict(), {
      wrapper: wrapper(),
    });
    onlineManager.setOnline(false);
    try {
      act(() =>
        result.current.predict({
          model,
          modelUri: "model.onnx",
          imageUri: saved.imageUri,
          bbox: saved.bbox,
          gridZoom: saved.gridZoom,
          resolution: saved.resolution,
          params: saved.params,
        }),
      );
      await waitFor(() => expect(runPredict).toHaveBeenCalled());
      act(() => {
        result.current.cancelPrediction();
        result.current.clearPredictions();
      });
    } finally {
      onlineManager.setOnline(true);
    }
    await act(async () => finishRun());

    expect(result.current.result).toBeNull();
    await waitFor(() => expect(result.current.isPredicting).toBe(false));
  });

  it("stops waiting for the model when the page closes", async () => {
    let aborted = false;
    vi.mocked(waitForModel).mockImplementation(
      (_endpoint, signal) =>
        new Promise<void>(() => {
          signal?.addEventListener("abort", () => {
            aborted = true;
          });
        }),
    );
    const model = {
      id: "buildings",
      properties: { "mlm:input": [{ name: "image" }] },
      assets: {
        "mlm:inference-endpoint": { href: "https://example.com/predict" },
      },
    } as unknown as BaseModelStacItem;
    const { result, unmount } = renderHook(() => useFairPredict(), {
      wrapper: wrapper(),
    });
    act(() =>
      result.current.predict({
        model,
        modelUri: "model.onnx",
        imageUri: saved.imageUri,
        bbox: saved.bbox,
        gridZoom: saved.gridZoom,
        resolution: saved.resolution,
        params: saved.params,
      }),
    );
    await waitFor(() => expect(waitForModel).toHaveBeenCalled());

    unmount();

    expect(aborted).toBe(true);
  });

  it("shows each stage, with the model waking and the footprints fetching together", async () => {
    const footprints = {
      key: "buildings_geojson_uri",
      label: "Building footprints",
    } as GeoJSONInput;
    let modelAwake: () => void = () => {};
    vi.mocked(waitForModel).mockReturnValue(
      new Promise<void>((resolve) => {
        modelAwake = resolve;
      }),
    );
    let fetched: () => void = () => {};
    vi.mocked(resolveGeoJSONInputs).mockImplementation(
      (_inputs, _sources, _bbox, _signal, onFetch) =>
        new Promise((resolve) => {
          onFetch?.(footprints, false);
          fetched = () => {
            onFetch?.(footprints, true);
            resolve({ buildings_geojson_uri: "https://example.org/b.geojson" });
          };
        }),
    );
    vi.mocked(runPredict).mockImplementation(
      (_endpoint, _payload, signal) =>
        new Promise((_resolve, reject) => {
          signal?.addEventListener("abort", () =>
            reject(new Error("canceled")),
          );
        }),
    );
    const model = {
      id: "damage",
      properties: { "mlm:input": [{ name: "post" }] },
      assets: {
        "mlm:inference-endpoint": { href: "https://example.com/predict" },
      },
    } as unknown as BaseModelStacItem;
    const { result } = renderHook(() => useFairPredict(), {
      wrapper: wrapper(),
    });
    const steps = () =>
      result.current.stages.map(({ label, done, pending }) => [
        label,
        pending ? "pending" : done ? "done" : "running",
      ]);

    act(() =>
      result.current.predict({
        model,
        modelUri: "model.onnx",
        imageUri: saved.imageUri,
        bbox: saved.bbox,
        gridZoom: saved.gridZoom,
        resolution: saved.resolution,
        params: saved.params,
      }),
    );
    await waitFor(() =>
      expect(steps()).toEqual([
        ["Waking up the model", "running"],
        ["Fetching building footprints", "running"],
        ["Running the model", "pending"],
      ]),
    );

    act(() => modelAwake());
    await waitFor(() =>
      expect(steps()).toEqual([
        ["Waking up the model", "done"],
        ["Fetching building footprints", "running"],
        ["Running the model", "pending"],
      ]),
    );
    expect(runPredict).not.toHaveBeenCalled();

    act(() => fetched());
    await waitFor(() =>
      expect(steps()).toEqual([
        ["Waking up the model", "done"],
        ["Fetching building footprints", "done"],
        ["Running the model", "running"],
      ]),
    );

    act(() => result.current.cancelPrediction());
    await waitFor(() => expect(result.current.isPredicting).toBe(false));
    expect(result.current.stages).toEqual([]);
    expect(result.current.result).toBeNull();
  });

  it("stops fetching the model inputs when the model doesn't start", async () => {
    vi.mocked(waitForModel).mockRejectedValue(new Error("no start"));
    let fetchSignal: AbortSignal | undefined;
    vi.mocked(resolveGeoJSONInputs).mockImplementation(
      (_inputs, _sources, _bbox, signal) => {
        fetchSignal = signal;
        return new Promise(() => {});
      },
    );
    const model = {
      id: "damage",
      properties: { "mlm:input": [{ name: "post" }] },
      assets: {
        "mlm:inference-endpoint": { href: "https://example.com/predict" },
      },
    } as unknown as BaseModelStacItem;
    const { result } = renderHook(() => useFairPredict(), {
      wrapper: wrapper(),
    });

    act(() =>
      result.current.predict({
        model,
        modelUri: "model.onnx",
        imageUri: saved.imageUri,
        bbox: saved.bbox,
        gridZoom: saved.gridZoom,
        resolution: saved.resolution,
        params: saved.params,
      }),
    );

    await waitFor(() => expect(result.current.error).toBe("no start"));
    expect(fetchSignal?.aborted).toBe(true);
  });

  it("ignores a stopped run's late fetch updates in the next run", async () => {
    const footprints = {
      key: "buildings_geojson_uri",
      label: "Building footprints",
    } as GeoJSONInput;
    vi.mocked(waitForModel).mockResolvedValue(undefined);
    vi.mocked(runPredict).mockReturnValue(new Promise(() => {}));
    let lateFetch: () => void = () => {};
    vi.mocked(resolveGeoJSONInputs)
      .mockImplementationOnce(
        (_inputs, _sources, _bbox, signal, onFetch) =>
          new Promise((_resolve, reject) => {
            onFetch?.(footprints, false);
            lateFetch = () => onFetch?.(footprints, true);
            signal?.addEventListener("abort", () =>
              reject(new Error("canceled")),
            );
          }),
      )
      .mockReturnValueOnce(new Promise(() => {}));
    const model = {
      id: "damage",
      properties: { "mlm:input": [{ name: "post" }] },
      assets: {
        "mlm:inference-endpoint": { href: "https://example.com/predict" },
      },
    } as unknown as BaseModelStacItem;
    const { result } = renderHook(() => useFairPredict(), {
      wrapper: wrapper(),
    });
    const run = () =>
      act(() =>
        result.current.predict({
          model,
          modelUri: "model.onnx",
          imageUri: saved.imageUri,
          bbox: saved.bbox,
          gridZoom: saved.gridZoom,
          resolution: saved.resolution,
          params: saved.params,
        }),
      );

    run();
    await waitFor(() => expect(result.current.stages).toHaveLength(3));
    act(() => result.current.cancelPrediction());
    await waitFor(() => expect(result.current.isPredicting).toBe(false));

    run();
    await waitFor(() =>
      expect(result.current.stages.map(({ label }) => label)).toEqual([
        "Waking up the model",
        "Running the model",
      ]),
    );
    act(() => lateFetch());
    expect(result.current.stages.map(({ label }) => label)).toEqual([
      "Waking up the model",
      "Running the model",
    ]);
  });
});

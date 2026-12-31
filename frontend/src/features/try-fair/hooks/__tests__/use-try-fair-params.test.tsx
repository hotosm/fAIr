import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  NuqsTestingAdapter,
  type OnUrlUpdateFunction,
} from "nuqs/adapters/testing";
import {
  TRY_FAIR_PARAM_DEFAULTS,
  useDefaultSampleInLink,
  useTryFairParams,
} from "@/features/try-fair/hooks/use-try-fair-params";
import {
  ModelType,
  TileServiceType,
  TryFairMapOutputType,
  TryFairResolution,
} from "@/enums";
import React from "react";
import { BASE_API_URL } from "@/config";
import type { BaseModelStacItem } from "@/features/try-fair/api/stac";

const BUILDINGS = "dinov3s-buildings";

const catalogue = vi.hoisted(() => ({
  base: [] as BaseModelStacItem[],
  local: [] as BaseModelStacItem[],
  unpinned: [] as BaseModelStacItem[],
  lookupLoading: false,
  lookupFailed: false,
  stacLoading: false,
  categoriesLoading: false,
  categoriesFailed: false,
  buildingsDefault: null as string | null,
  treesDefault: null as string | null,
  localRows: [] as {
    stac_item_id: string;
    category: string;
    stac: BaseModelStacItem;
  }[],
}));
const stacModel = (): BaseModelStacItem => ({
  id: "sample-model",
  type: "Feature",
  assets: {},
  properties: {
    title: "Recommended model",
    description: "",
    deprecated: false,
    "mlm:name": "Recommended model",
    "mlm:architecture": "",
    "mlm:tasks": [],
    "mlm:input": [{ name: "image" }],
    "mlm:framework": "",
    "fair:pinned": false,
    "mlm:hyperparameters": {},
    "fair:hyperparameters_spec": [],
    "fair:category": "buildings",
    keywords: ["buildings"],
    providers: [],
  },
});
beforeEach(() => {
  catalogue.base = [];
  catalogue.local = [];
  catalogue.unpinned = [];
  catalogue.localRows = [];
  catalogue.lookupLoading = false;
  catalogue.lookupFailed = false;
  catalogue.stacLoading = false;
  catalogue.categoriesLoading = false;
  catalogue.categoriesFailed = false;
  catalogue.buildingsDefault = null;
  catalogue.treesDefault = null;
});

vi.mock("@/features/try-fair/hooks/use-base-models", () => ({
  useStacBaseModels: () => ({
    models: catalogue.base,
    loading: catalogue.stacLoading,
  }),
  useStacLocalModels: () => ({
    models: catalogue.local,
    loading: catalogue.stacLoading,
  }),
}));

const categoriesError = new Error("Request failed with status code 429");

vi.mock("@/features/try-fair/api/features-to-map", () => ({
  useGetFeaturesToMap: () => ({
    isPending: catalogue.categoriesLoading || catalogue.categoriesFailed,
    errorUpdateCount: catalogue.categoriesFailed ? 1 : 0,
    error: catalogue.categoriesFailed ? categoriesError : null,
    data:
      catalogue.categoriesLoading || catalogue.categoriesFailed
        ? undefined
        : {
            results: [
              { slug: "buildings", default_model: catalogue.buildingsDefault },
              { slug: "trees", default_model: catalogue.treesDefault },
            ],
          },
  }),
  useGetAPIBaseModelById: (id: string, enabled: boolean) => ({
    isLoading: enabled && catalogue.lookupLoading,
    isLoadingError: enabled && catalogue.lookupFailed,
    isSuccess: enabled && !catalogue.lookupLoading && !catalogue.lookupFailed,
    data:
      enabled && !catalogue.lookupLoading
        ? {
            results: catalogue.unpinned
              .filter((stac) => stac.id === id)
              .map((stac) => ({ stac_item_id: stac.id, stac })),
          }
        : undefined,
  }),
  useGetAPILocalModelById: (id: string, enabled: boolean) => ({
    isLoading: enabled && catalogue.lookupLoading,
    isLoadingError: enabled && catalogue.lookupFailed,
    isSuccess: enabled && !catalogue.lookupLoading && !catalogue.lookupFailed,
    data:
      enabled && !catalogue.lookupLoading
        ? {
            results: catalogue.localRows.filter(
              (row) => row.stac_item_id === id,
            ),
          }
        : undefined,
  }),
}));

describe("useTryFairParams", () => {
  const createWrapper = (
    searchParams?: Record<string, string>,
    onUrlUpdate?: OnUrlUpdateFunction,
  ) => {
    return ({ children }: { children: React.ReactNode }) => (
      <NuqsTestingAdapter searchParams={searchParams} onUrlUpdate={onUrlUpdate}>
        {children}
      </NuqsTestingAdapter>
    );
  };

  it("restores an unpinned advanced model from the URL in sample mode", () => {
    const unpinned = { ...stacModel(), id: "sklearn-rgb-segmentation" };
    catalogue.unpinned = [unpinned];
    const { result } = renderHook(() => useTryFairParams(), {
      wrapper: createWrapper({
        model: "sklearn-rgb-segmentation",
        selectedModelId: "sklearn-rgb-segmentation",
        mappingMode: "advanced",
        resolution: "mid",
        confidence: "0.5",
      }),
    });
    expect(result.current.mode).toBe(ModelType.DEMO);
    expect(result.current.selectedModel).toBe(unpinned);
  });

  it.each([
    ["advanced", "chesapeake-rsc-v2"],
    ["basic", "chesapeake-rsc-v2"],
  ])(
    "in %s mode, a link with only `model` gives selectedModelId %s",
    (mappingMode, expected) => {
      const { result } = renderHook(() => useTryFairParams(), {
        wrapper: createWrapper({
          model: "chesapeake-rsc-v2",
          mappingMode,
          mode: ModelType.IMAGERY,
        }),
      });
      expect(result.current.selectedModelId).toBe(expected);
    },
  );

  it("keeps a link's unpinned model in basic mode", () => {
    const building = { ...stacModel(), id: BUILDINGS };
    const unpinned = { ...stacModel(), id: "sklearn-rgb-segmentation" };
    catalogue.base = [building];
    catalogue.buildingsDefault = BUILDINGS;
    catalogue.unpinned = [unpinned];
    const { result } = renderHook(() => useTryFairParams(), {
      wrapper: createWrapper({
        model: "sklearn-rgb-segmentation",
        mappingMode: "basic",
      }),
    });
    expect(result.current.selectedModel).toBe(unpinned);
  });

  it("selects no model on a clean visit when the category has no default", () => {
    catalogue.base = [{ ...stacModel(), id: BUILDINGS }];
    const { result } = renderHook(() => useTryFairParams(), {
      wrapper: createWrapper(),
    });
    expect(result.current.selectedModel).toBeNull();
  });

  it("opens the buildings category's default model on a clean visit", () => {
    const chosen = { ...stacModel(), id: "chosen-buildings" };
    catalogue.base = [{ ...stacModel(), id: BUILDINGS }, chosen];
    catalogue.buildingsDefault = "chosen-buildings";
    const { result } = renderHook(() => useTryFairParams(), {
      wrapper: createWrapper(),
    });
    expect(result.current.selectedModel).toBe(chosen);
    expect(result.current.modelId).toBe("chosen-buildings");
  });

  it.each([
    ["a model the user picks", "push", "pickModel"],
    ["a model set by the page", "replace", "setModelId"],
  ] as const)(
    "adds %s to the browser history with %s",
    async (_case, history, setter) => {
      const onUrlUpdate = vi.fn<OnUrlUpdateFunction>();
      const { result } = renderHook(() => useTryFairParams(), {
        wrapper: createWrapper({ model: "chesapeake-rsc-v2" }, onUrlUpdate),
      });
      await act(async () => {
        await result.current[setter]("bogota-trees");
      });
      expect(onUrlUpdate).toHaveBeenLastCalledWith(
        expect.objectContaining({
          options: expect.objectContaining({ history }),
        }),
      );
    },
  );

  it("reports the default sample without writing it to the URL itself", async () => {
    catalogue.base = [{ ...stacModel(), id: "chosen-buildings" }];
    catalogue.buildingsDefault = "chosen-buildings";
    const onUrlUpdate = vi.fn<OnUrlUpdateFunction>();
    const { result } = renderHook(() => useTryFairParams(), {
      wrapper: createWrapper({}, onUrlUpdate),
    });
    expect(result.current.isDefaultModel).toBe(true);
    expect(result.current.modelId).toBe("chosen-buildings");
    // Profile pages use this hook too; only the Start Mapping page writes the model.
    await act(async () => {});
    expect(onUrlUpdate).not.toHaveBeenCalled();
  });

  it.each([
    {
      mode: ModelType.DEMO,
      isDefaultModel: true,
      loading: false,
      writes: true,
    },
    {
      mode: ModelType.IMAGERY,
      isDefaultModel: true,
      loading: false,
      writes: false,
    },
    {
      mode: ModelType.DEMO,
      isDefaultModel: false,
      loading: false,
      writes: false,
    },
    {
      mode: ModelType.DEMO,
      isDefaultModel: true,
      loading: true,
      writes: false,
    },
  ])(
    "writes the default sample into the link only for a bare sample link (%o)",
    ({ writes, ...state }) => {
      const setModelId = vi.fn();
      renderHook(() =>
        useDefaultSampleInLink({
          ...state,
          sampleId: "chosen-buildings",
          setModelId,
        }),
      );
      expect(setModelId.mock.calls).toEqual(
        writes ? [["chosen-buildings"]] : [],
      );
    },
  );

  it("knows when the link names its model", () => {
    catalogue.base = [{ ...stacModel(), id: BUILDINGS }];
    const { result } = renderHook(() => useTryFairParams(), {
      wrapper: createWrapper({ model: BUILDINGS }),
    });
    expect(result.current.isDefaultModel).toBe(false);
  });

  it("ignores a category default that isn't a sample", () => {
    catalogue.base = [{ ...stacModel(), id: BUILDINGS }];
    catalogue.buildingsDefault = "unpinned-buildings";
    const { result } = renderHook(() => useTryFairParams(), {
      wrapper: createWrapper(),
    });
    expect(result.current.selectedModel).toBeNull();
  });

  it("holds a clean visit until the categories load", () => {
    catalogue.categoriesLoading = true;
    catalogue.base = [{ ...stacModel(), id: BUILDINGS }];
    const { result } = renderHook(() => useTryFairParams(), {
      wrapper: createWrapper(),
    });
    expect(result.current.linkedModelLoading).toBe(true);
    expect(result.current.selectedModel).toBeNull();
  });

  it("keeps the URL's model over the category default", () => {
    const linked = { ...stacModel(), id: BUILDINGS };
    catalogue.base = [linked, { ...stacModel(), id: "chosen-buildings" }];
    catalogue.buildingsDefault = "chosen-buildings";
    const { result } = renderHook(() => useTryFairParams(), {
      wrapper: createWrapper({ model: BUILDINGS }),
    });
    expect(result.current.selectedModel).toBe(linked);
  });

  it("reports failed categories and selects no model while they refetch", () => {
    catalogue.categoriesFailed = true;
    catalogue.base = [{ ...stacModel(), id: BUILDINGS }];
    const { result } = renderHook(() => useTryFairParams(), {
      wrapper: createWrapper(),
    });
    expect(result.current.categoriesFailed).toBe(true);
    expect(result.current.categoriesError).toBe(categoriesError);
    expect(result.current.selectedModel).toBeNull();
    expect(result.current.linkedModelLoading).toBe(false);
  });

  it("does not wait on the categories when the URL names a model", () => {
    catalogue.categoriesLoading = true;
    catalogue.base = [{ ...stacModel(), id: BUILDINGS }];
    const { result } = renderHook(() => useTryFairParams(), {
      wrapper: createWrapper({ model: BUILDINGS }),
    });
    expect(result.current.linkedModelLoading).toBe(false);
  });

  it.each([
    [{ recommended: 18, min: 17, max: 20 }, TryFairResolution.LOW],
    [{ recommended: 17, min: 16, max: 19 }, 17],
  ])("starts at the zoom the model recommends (%o)", (zoom, expected) => {
    const model = stacModel();
    model.properties["fair:preview"] = {
      center: [0, 0],
      zoom,
      imagery: { url: "https://example.com/{z}/{x}/{y}.png", type: "tms" },
    };
    catalogue.base = [model];
    const { result } = renderHook(() => useTryFairParams(), {
      wrapper: createWrapper({ model: "sample-model", resolution: "21" }),
    });
    expect(result.current.resolution).toBe(expected);
    expect(result.current.isParametersDefault).toBe(true);
  });

  it("reads a URL preset outside the model's zoom range as its recommended zoom", () => {
    const model = stacModel();
    model.properties["fair:preview"] = {
      center: [0, 0],
      zoom: { recommended: 18, min: 17, max: 19 },
      imagery: { url: "https://example.com/{z}/{x}/{y}.png", type: "tms" },
    };
    catalogue.base = [model];
    const { result } = renderHook(() => useTryFairParams(), {
      wrapper: createWrapper({ model: "sample-model", resolution: "high" }),
    });
    expect(result.current.resolution).toBe(TryFairResolution.LOW);
  });

  it("starts at Mid", () => {
    catalogue.base = [stacModel()];
    const { result } = renderHook(() => useTryFairParams(), {
      wrapper: createWrapper({ model: "sample-model" }),
    });
    expect(result.current.resolution).toBe(TryFairResolution.MID);
    expect(result.current.urlState.resolution).toBe(TryFairResolution.MID);
    expect(result.current.isParametersDefault).toBe(true);
  });

  it("keeps an explicit URL size until a reset returns it to Mid", () => {
    catalogue.base = [stacModel()];
    const { result } = renderHook(() => useTryFairParams(), {
      wrapper: createWrapper({ model: "sample-model", resolution: "low" }),
    });
    expect(result.current.resolution).toBe(TryFairResolution.LOW);
    expect(result.current.isParametersDefault).toBe(false);
    act(() => {
      result.current.resetParameters();
    });
    expect(result.current.resolution).toBe(TryFairResolution.MID);
    expect(result.current.isParametersDefault).toBe(true);
  });

  it.each([
    ["17", 17],
    ["16", 16],
    ["22", 22],
    ["24", 24],
    ["18", TryFairResolution.LOW],
    ["15", TryFairResolution.MID],
    ["25", TryFairResolution.MID],
    ["17.5", TryFairResolution.MID],
    ["invalid", TryFairResolution.MID],
  ])("reads the URL resolution %s as %s", (resolution, expected) => {
    const { result } = renderHook(() => useTryFairParams(), {
      wrapper: createWrapper({ model: "sample-model", resolution }),
    });
    expect(result.current.resolution).toBe(expected);
  });

  it("stores a zoom set in Advanced Settings in the resolution param", () => {
    const { result } = renderHook(() => useTryFairParams(), {
      wrapper: createWrapper({ model: "sample-model" }),
    });
    act(() => {
      result.current.setResolution(17);
    });
    expect(result.current.resolution).toBe(17);
    expect(result.current.urlState.resolution).toBe("17");
  });

  it("keeps a restored prediction's zoom from Advanced Settings", async () => {
    catalogue.base = [stacModel()];
    const { result } = renderHook(() => useTryFairParams(), {
      wrapper: createWrapper({ model: "sample-model" }),
    });
    await act(async () => {
      await result.current.restoreParams({
        ...result.current.urlState,
        resolution: "17",
      });
    });
    expect(result.current.resolution).toBe(17);
  });

  it("restores a history entry's model, imagery, output, and parameters atomically", async () => {
    const onUrlUpdate = vi.fn();
    const { result } = renderHook(() => useTryFairParams(), {
      wrapper: createWrapper({}, onUrlUpdate),
    });
    const snapshot = {
      ...result.current.urlState,
      model: "saved-model",
      selectedModelId: "saved-model",
      output: TryFairMapOutputType.POINTS,
      resolution: TryFairResolution.HIGH,
      confidence: 0.23,
      feature: "trees",
      mode: ModelType.IMAGERY,
      imagery: "https://example.com/saved/{z}/{x}/{y}.png",
      imageryType: TileServiceType.XYZ,
      oamItem: null,
      chooseLocation: false,
      params: { confidence_threshold: 0.23, seed_min_distance: 8 },
    };
    await act(async () => {
      await result.current.restoreParams(snapshot);
    });
    expect(onUrlUpdate).toHaveBeenCalledOnce();
    const search = onUrlUpdate.mock.calls[0][0].searchParams as URLSearchParams;
    expect(search.get("model")).toBe("saved-model");
    expect(search.get("imagery")).toBe(snapshot.imagery);
    expect(search.get("output")).toBe(TryFairMapOutputType.POINTS);
    expect(search.get("resolution")).toBe(TryFairResolution.HIGH);
    expect(JSON.parse(search.get("params")!)).toEqual(snapshot.params);
  });

  it("keeps the current mapping mode when restoring a run saved in another mode", async () => {
    const onUrlUpdate = vi.fn();
    const { result } = renderHook(() => useTryFairParams(), {
      wrapper: createWrapper({ mappingMode: "advanced" }, onUrlUpdate),
    });
    await act(async () => {
      await result.current.restoreParams({
        ...result.current.urlState,
        model: "saved-model",
        mappingMode: "basic",
      });
    });
    const search = onUrlUpdate.mock.calls[0][0].searchParams as URLSearchParams;
    expect(search.get("model")).toBe("saved-model");
    expect(search.get("mappingMode")).toBe("advanced");
    expect(result.current.mappingMode).toBe("advanced");
  });

  it("should initialize with default parameters when no query params are supplied", () => {
    const { result } = renderHook(() => useTryFairParams(), {
      wrapper: createWrapper(),
    });

    expect(result.current.modelId).toBeNull();
    expect(result.current.outputType).toBe(TryFairMapOutputType.POLYGON);
    expect(result.current.resolution).toBe(TryFairResolution.MID);
    expect(result.current.confidence).toBe(TRY_FAIR_PARAM_DEFAULTS.confidence);
    expect(result.current.feature).toBe(TRY_FAIR_PARAM_DEFAULTS.feature);
    expect(result.current.mode).toBe(ModelType.DEMO);
    expect(result.current.imageryUrl).toBeNull();
    expect(result.current.imageryTileServiceType).toBeNull();
    expect(result.current.oamItemId).toBeNull();
    expect(result.current.chooseLocation).toBe(false);
    expect(result.current.isParametersDefault).toBe(true);
  });

  it("takes the feature from the linked model when the URL has none", () => {
    const tanks = {
      ...stacModel(),
      id: "bogota-tanks",
      properties: {
        ...stacModel().properties,
        "fair:category": "water-tanks",
      },
    };
    catalogue.base = [tanks];
    const { result } = renderHook(() => useTryFairParams(), {
      wrapper: createWrapper({ model: "bogota-tanks" }),
    });
    expect(result.current.feature).toBe("water-tanks");
    expect(result.current.urlState.feature).toBe("water-tanks");
  });

  it("finds an unpinned linked model by id and takes its feature", () => {
    const trees = {
      ...stacModel(),
      id: "my-trees",
      properties: { ...stacModel().properties, "fair:category": "trees" },
    };
    catalogue.unpinned = [trees];
    const { result } = renderHook(() => useTryFairParams(), {
      wrapper: createWrapper({ model: "my-trees", mappingMode: "advanced" }),
    });
    expect(result.current.selectedModel).toBe(trees);
    expect(result.current.feature).toBe("trees");
  });

  it("takes a pinned local model's feature from its API row", () => {
    const { "fair:category": _category, ...properties } =
      stacModel().properties;
    const localTrees = {
      ...stacModel(),
      id: "local-trees",
      properties,
    } as BaseModelStacItem;
    catalogue.local = [localTrees];
    catalogue.localRows = [
      { stac_item_id: "local-trees", category: "trees", stac: localTrees },
    ];
    const { result } = renderHook(() => useTryFairParams(), {
      wrapper: createWrapper({ model: "local-trees" }),
    });
    expect(result.current.selectedModel).toBe(localTrees);
    expect(result.current.feature).toBe("trees");
  });

  it("reports the linked model as loading until its lookup returns", () => {
    catalogue.lookupLoading = true;
    const { result } = renderHook(() => useTryFairParams(), {
      wrapper: createWrapper({ model: "my-trees", mappingMode: "advanced" }),
    });
    expect(result.current.linkedModelLoading).toBe(true);
  });

  it("reports a linked model whose lookup failed", () => {
    catalogue.lookupFailed = true;
    const { result } = renderHook(() => useTryFairParams(), {
      wrapper: createWrapper({ model: "my-trees", mappingMode: "advanced" }),
    });
    expect(result.current.linkedModelProblem).toBe("failed");
  });

  it("does not report a failed category lookup for a pinned local model", () => {
    catalogue.lookupFailed = true;
    catalogue.local = [{ ...stacModel(), id: "local-trees" }];
    const { result } = renderHook(() => useTryFairParams(), {
      wrapper: createWrapper({ model: "local-trees" }),
    });
    expect(result.current.linkedModelProblem).toBeNull();
  });

  it("reports a linked model id that matches no model", () => {
    const { result } = renderHook(() => useTryFairParams(), {
      wrapper: createWrapper({
        model: "no-such-model",
        mappingMode: "advanced",
      }),
    });
    expect(result.current.linkedModelProblem).toBe("not-found");
  });

  it("in basic mode, falls back to the category default when the link's model is not found", () => {
    const building = { ...stacModel(), id: BUILDINGS };
    catalogue.base = [building];
    catalogue.buildingsDefault = BUILDINGS;
    const { result } = renderHook(() => useTryFairParams(), {
      wrapper: createWrapper({ model: "no-such-model", mappingMode: "basic" }),
    });
    expect(result.current.linkedModelProblem).toBe("not-found");
    expect(result.current.selectedModel).toBe(building);
  });

  it("in basic mode, falls back to the default of the link's own category", () => {
    const building = { ...stacModel(), id: BUILDINGS };
    const trees = { ...stacModel(), id: "trees-sample" };
    catalogue.base = [building, trees];
    catalogue.buildingsDefault = BUILDINGS;
    catalogue.treesDefault = "trees-sample";
    const { result } = renderHook(() => useTryFairParams(), {
      wrapper: createWrapper({
        model: "no-such-model",
        feature: "trees",
        mappingMode: "basic",
      }),
    });
    expect(result.current.selectedModel).toBe(trees);
  });

  it("in basic mode, falls back to the buildings default when the link's category has none", () => {
    const building = { ...stacModel(), id: BUILDINGS };
    catalogue.base = [building];
    catalogue.buildingsDefault = BUILDINGS;
    const { result } = renderHook(() => useTryFairParams(), {
      wrapper: createWrapper({
        model: "no-such-model",
        feature: "trees",
        mappingMode: "basic",
      }),
    });
    expect(result.current.selectedModel).toBe(building);
  });

  it("in basic mode, keeps the link's model when its lookup failed, so a reload retries it", () => {
    const building = { ...stacModel(), id: BUILDINGS };
    catalogue.base = [building];
    catalogue.buildingsDefault = BUILDINGS;
    catalogue.lookupFailed = true;
    const { result } = renderHook(() => useTryFairParams(), {
      wrapper: createWrapper({ model: "my-trees", mappingMode: "basic" }),
    });
    expect(result.current.linkedModelProblem).toBe("failed");
    expect(result.current.selectedModel).toBeNull();
  });

  it("does not report a missing default model when the link names none", () => {
    const { result } = renderHook(() => useTryFairParams(), {
      wrapper: createWrapper({ mappingMode: "advanced" }),
    });
    expect(result.current.linkedModelProblem).toBeNull();
  });

  it("does not look a linked model up while the sample list is loading", () => {
    catalogue.stacLoading = true;
    catalogue.lookupLoading = true;
    const { result } = renderHook(() => useTryFairParams(), {
      wrapper: createWrapper({
        model: "bogota-trees",
        feature: "trees",
        mappingMode: "advanced",
      }),
    });
    expect(result.current.linkedModelLoading).toBe(false);
  });

  it("does not wait on a lookup for a pinned base model", () => {
    catalogue.lookupLoading = true;
    catalogue.base = [{ ...stacModel(), id: "bogota-trees" }];
    const { result } = renderHook(() => useTryFairParams(), {
      wrapper: createWrapper({ model: "bogota-trees" }),
    });
    expect(result.current.linkedModelLoading).toBe(false);
  });

  it("should hydrate parameters from URL search params", () => {
    const { result } = renderHook(() => useTryFairParams(), {
      wrapper: createWrapper({
        model: "custom-model",
        output: "points",
        resolution: "mid",
        confidence: "0.85",
        feature: "roads",
        mode: "imagery",
        imagery: "https://example.com/tiles/{z}/{x}/{y}.png",
        imageryType: "XYZ",
        oamItem: "item-123",
        inputImagery: JSON.stringify({
          pre: "https://pre.example/{z}/{x}/{y}",
        }),
        chooseLocation: "true",
        mappingMode: "advanced",
        selectedModelId: "chosen-model",
        params: JSON.stringify({ simplify_m: 1.25, seed_min_distance: 8 }),
      }),
    });

    expect(result.current.modelId).toBe("custom-model");
    expect(result.current.outputType).toBe(TryFairMapOutputType.POINTS);
    expect(result.current.resolution).toBe(TryFairResolution.MID);
    expect(result.current.confidence).toBe(0.85);
    expect(result.current.feature).toBe("roads");
    expect(result.current.mode).toBe(ModelType.IMAGERY);
    expect(result.current.imageryUrl).toBe(
      "https://example.com/tiles/{z}/{x}/{y}.png",
    );
    expect(result.current.imageryTileServiceType).toBe(TileServiceType.XYZ);
    expect(result.current.oamItemId).toBe("item-123");
    expect(result.current.inputImagery).toEqual({
      pre: "https://pre.example/{z}/{x}/{y}",
    });
    expect(result.current.chooseLocation).toBe(true);
    expect(result.current.isParametersDefault).toBe(false);
    expect(result.current.parameterOverrides).toEqual({
      simplify_m: 1.25,
      seed_min_distance: 8,
    });
    expect(result.current.urlState).toEqual({
      model: "custom-model",
      output: "points",
      resolution: "mid",
      confidence: 0.85,
      feature: "roads",
      mode: "imagery",
      imagery: "https://example.com/tiles/{z}/{x}/{y}.png",
      imageryType: "XYZ",
      oamItem: "item-123",
      inputImagery: { pre: "https://pre.example/{z}/{x}/{y}" },
      inputSources: null,
      chooseLocation: true,
      mappingMode: "advanced",
      selectedModelId: "chosen-model",
      params: { simplify_m: 1.25, seed_min_distance: 8 },
      area: null,
    });
  });

  it("should handle chooseLocation state updates correctly", () => {
    const { result } = renderHook(() => useTryFairParams(), {
      wrapper: createWrapper(),
    });

    expect(result.current.chooseLocation).toBe(false);

    act(() => {
      result.current.setChooseLocation(true);
    });
    expect(result.current.chooseLocation).toBe(true);

    act(() => {
      result.current.setChooseLocation(false);
    });
    expect(result.current.chooseLocation).toBe(false);
  });

  it("should update parameters via updater functions", () => {
    const { result } = renderHook(() => useTryFairParams(), {
      wrapper: createWrapper(),
    });

    act(() => {
      result.current.setModelId("new-model");
      result.current.setOutputType(TryFairMapOutputType.CLUSTER);
      result.current.setResolution(TryFairResolution.HIGH);
      result.current.setConfidence(0.9);
      result.current.setFeature("water");
      result.current.setMode(ModelType.IMAGERY);
    });

    expect(result.current.modelId).toBe("new-model");
    expect(result.current.outputType).toBe(TryFairMapOutputType.CLUSTER);
    expect(result.current.resolution).toBe(TryFairResolution.HIGH);
    expect(result.current.confidence).toBe(0.9);
    expect(result.current.feature).toBe("water");
    expect(result.current.mode).toBe(ModelType.IMAGERY);
  });

  it("reads the grid area from the URL", () => {
    const { result } = renderHook(() => useTryFairParams(), {
      wrapper: createWrapper({ area: "-13.2372,8.4753" }),
    });
    expect(result.current.area).toEqual([-13.2372, 8.4753]);
  });

  it.each(["-13.2372", ",", "12,", "1,2,3", "200,8"])(
    "reads a malformed area %j as no area",
    (area) => {
      const { result } = renderHook(() => useTryFairParams(), {
        wrapper: createWrapper({ area }),
      });
      expect(result.current.area).toBeNull();
    },
  );

  it("writes the grid area as lng,lat to six decimals", async () => {
    const onUrlUpdate = vi.fn();
    const { result } = renderHook(() => useTryFairParams(), {
      wrapper: createWrapper({}, onUrlUpdate),
    });
    await act(async () => {
      await result.current.setArea([-13.23721234, 8.47531234]);
    });
    expect(onUrlUpdate).toHaveBeenCalledOnce();
    const search = onUrlUpdate.mock.calls[0][0].searchParams as URLSearchParams;
    expect(search.get("area")).toBe("-13.237212,8.475312");
  });

  it("should set and clear imagery parameters via setImagery", () => {
    const { result } = renderHook(() => useTryFairParams(), {
      wrapper: createWrapper(),
    });

    act(() => {
      result.current.setImagery({
        url: "https://tiles.example.com/{z}/{x}/{y}.png",
        tileServiceType: TileServiceType.TMS,
        oamItemId: "oam-999",
      });
    });

    expect(result.current.imageryUrl).toBe(
      "https://tiles.example.com/{z}/{x}/{y}.png",
    );
    expect(result.current.imageryTileServiceType).toBe(TileServiceType.TMS);
    expect(result.current.oamItemId).toBe("oam-999");
  });

  it("keeps only non-default GeoJSON input sources in the URL", () => {
    const { result } = renderHook(() => useTryFairParams(), {
      wrapper: createWrapper(),
    });

    act(() => {
      result.current.setInputSource("buildings_geojson_uri", {
        source: "postpass",
      });
    });
    expect(result.current.inputSources).toEqual({
      buildings_geojson_uri: { source: "postpass" },
    });

    act(() => {
      result.current.setInputSource("buildings_geojson_uri", {
        source: "raw-data",
      });
    });
    expect(result.current.inputSources).toEqual({});
    expect(result.current.urlState.inputSources).toBeNull();
  });

  it("keeps edited OpenStreetMap tags and a map request in the URL", () => {
    const { result } = renderHook(() => useTryFairParams(), {
      wrapper: createWrapper(),
    });
    const edited = {
      source: "raw-data" as const,
      tags: { building: ["*"], "ruins:building": ["*"] },
    };
    const request = {
      source: "map-request" as const,
      id: 12,
      name: "Trishuli",
    };

    act(() => {
      result.current.setInputSource("buildings_geojson_uri", edited);
      result.current.setInputSource("roads_geojson_uri", request);
    });

    expect(result.current.inputSources).toEqual({
      buildings_geojson_uri: edited,
      roads_geojson_uri: request,
    });
    expect(result.current.urlState.inputSources).toEqual({
      buildings_geojson_uri: edited,
      roads_geojson_uri: request,
    });
  });

  it.each([
    ["an http link", { source: "link", url: "http://example.org/b.geojson" }],
    ["empty tags", { source: "raw-data", tags: {} }],
    ["a tag without values", { source: "raw-data", tags: { building: [] } }],
    ["a tag given as text", { source: "postpass", tags: { building: "yes" } }],
    ["tags given as a list", { source: "raw-data", tags: ["building"] }],
    ["a map request without an id", { source: "map-request", name: "x" }],
    [
      "a map request with a text id",
      { source: "map-request", id: "12", name: "x" },
    ],
    [
      "a file served elsewhere",
      {
        source: "file",
        url: "https://attacker.example/predictions/uploads/x.geojson",
        name: "osm.geojson",
      },
    ],
  ])("ignores shared input sources with %s", (_, source) => {
    const { result } = renderHook(() => useTryFairParams(), {
      wrapper: createWrapper({
        inputSources: JSON.stringify({ buildings_geojson_uri: source }),
      }),
    });

    expect(result.current.inputSources).toEqual({});
  });

  it("keeps a shared https link and an upload served by the fAIr API", () => {
    const sources = {
      buildings_geojson_uri: {
        source: "link",
        url: "https://example.org/b.geojson",
      },
      roads_geojson_uri: {
        source: "file",
        url: new URL("predictions/uploads/x.geojson", BASE_API_URL).href,
        name: "roads.geojson",
      },
    };
    const { result } = renderHook(() => useTryFairParams(), {
      wrapper: createWrapper({ inputSources: JSON.stringify(sources) }),
    });

    expect(result.current.inputSources).toEqual(sources);
  });

  it("clears input imagery when the main imagery changes", () => {
    const { result } = renderHook(() => useTryFairParams(), {
      wrapper: createWrapper(),
    });

    act(() => {
      result.current.setInputImagery("pre", "https://pre.example/{z}/{x}/{y}");
    });
    expect(result.current.inputImagery).toEqual({
      pre: "https://pre.example/{z}/{x}/{y}",
    });

    act(() => {
      result.current.setImageryMode({
        url: "https://post.example/{z}/{x}/{y}",
        tileServiceType: TileServiceType.XYZ,
        oamItemId: null,
      });
    });
    expect(result.current.inputImagery).toEqual({});
  });

  it("should reset parameters to default values when resetParameters is called", () => {
    const { result } = renderHook(() => useTryFairParams(), {
      wrapper: createWrapper({
        resolution: "high",
        confidence: "0.3",
      }),
    });

    expect(result.current.isParametersDefault).toBe(false);

    act(() => {
      result.current.resetParameters();
    });

    expect(result.current.resolution).toBe(TRY_FAIR_PARAM_DEFAULTS.resolution);
    expect(result.current.confidence).toBe(TRY_FAIR_PARAM_DEFAULTS.confidence);
    expect(result.current.isParametersDefault).toBe(true);
  });

  it("applies a zoom, confidence and several parameters from Advanced Settings together", () => {
    const { result } = renderHook(() => useTryFairParams(), {
      wrapper: createWrapper({ params: JSON.stringify({ kept: 1 }) }),
    });

    act(() => {
      result.current.applySettings({
        resolution: 17,
        params: {
          confidence_threshold: 0.6,
          simplify_m: 0.5,
          seed_min_distance: 6,
          buildings_geojson_uri: "https://example.com/buildings.geojson",
        },
      });
    });

    expect(result.current.resolution).toBe(17);
    expect(result.current.confidence).toBe(0.6);
    expect(result.current.parameterOverrides).toEqual({
      kept: 1,
      simplify_m: 0.5,
      seed_min_distance: 6,
      buildings_geojson_uri: "https://example.com/buildings.geojson",
    });
  });

  it("stores advanced inference parameter overrides in URL state", async () => {
    const onUrlUpdate = vi.fn<OnUrlUpdateFunction>();
    const { result } = renderHook(() => useTryFairParams(), {
      wrapper: createWrapper(undefined, onUrlUpdate),
    });

    await act(async () => {
      await result.current.setParameterOverride("simplify_m", 0.9626);
      await result.current.setParameterOverride("seed_min_distance", 6);
    });

    expect(result.current.parameterOverrides).toEqual({
      simplify_m: 0.9626,
      seed_min_distance: 6,
    });
    const lastUrlUpdate =
      onUrlUpdate.mock.calls[onUrlUpdate.mock.calls.length - 1]?.[0];
    expect(
      JSON.parse(lastUrlUpdate?.searchParams.get("params") ?? "{}"),
    ).toEqual({ simplify_m: 0.9626, seed_min_distance: 6 });

    await act(async () => {
      await result.current.resetParameterOverrides();
    });
    expect(result.current.parameterOverrides).toEqual({});
  });
});

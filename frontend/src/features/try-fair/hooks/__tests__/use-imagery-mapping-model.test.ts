import { renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useImageryMappingModel } from "@/features/try-fair/hooks/use-imagery-mapping-model";
import { ModelType } from "@/enums";
import { useStartMappingStore } from "@/features/try-fair/utils/start-mapping-store";
import {
  useGetAllAPIBaseModels,
  useGetAllAPILocalModels,
  useGetAPIBaseModels,
  useGetAPILocalModels,
  useGetFeaturesToMap,
} from "@/features/try-fair/api/features-to-map";

vi.mock("@/features/try-fair/api/features-to-map", () => ({
  useGetAllAPIBaseModels: vi.fn(),
  useGetAllAPILocalModels: vi.fn(),
  useGetAPIBaseModels: vi.fn(),
  useGetAPILocalModels: vi.fn(),
  useGetFeaturesToMap: vi.fn(),
}));

describe("useImageryMappingModel", () => {
  const mockSelectedModel: any = {
    id: "stac-model-1",
    properties: {
      "mlm:name": "DINOv3 Buildings",
      "mlm:hyperparameters": {
        "inference.confidence_threshold": 0.7,
      },
      "fair:hyperparameters_spec": [
        {
          key: "confidence_threshold",
          type: "float",
          default: 0.7,
          description: "Confidence threshold",
        },
      ],
    },
    assets: {
      model: { href: "s3://models/stac-model-1.pt" },
    },
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(useGetAllAPIBaseModels).mockImplementation(useGetAPIBaseModels);
    vi.mocked(useGetAllAPILocalModels).mockImplementation(useGetAPILocalModels);
    useStartMappingStore.setState({
      currentModelType: ModelType.DEMO,
    });

    (useGetAPIBaseModels as any).mockReturnValue({
      data: { results: [] },
      isSuccess: true,
    });
    (useGetAPILocalModels as any).mockReturnValue({
      data: { results: [] },
      isSuccess: true,
    });
    (useGetFeaturesToMap as any).mockReturnValue({
      data: { results: [] },
      isPending: false,
      errorUpdateCount: 0,
    });
  });

  const apiModel = (id: string) => ({
    stac_item_id: id,
    stac: {
      id,
      properties: {
        "mlm:hyperparameters": {},
        "fair:hyperparameters_spec": [],
      },
      assets: {},
    },
  });

  it("uses the category's default model in IMAGERY mode", () => {
    useStartMappingStore.setState({ currentModelType: ModelType.IMAGERY });
    (useGetAPIBaseModels as any).mockReturnValue({
      data: { results: [apiModel("freetown-trees"), apiModel("bogota-trees")] },
      isSuccess: true,
    });
    (useGetFeaturesToMap as any).mockReturnValue({
      data: { results: [{ slug: "trees", default_model: "bogota-trees" }] },
      isPending: false,
      errorUpdateCount: 0,
    });
    const { result } = renderHook(() =>
      useImageryMappingModel({
        feature: "trees",
        confidence: 0.7,
        selectedModel: null,
      }),
    );
    expect(result.current.mappingModelId).toBe("bogota-trees");
  });

  it("in Advanced mode, selects no model, and reports none missing, when the default isn't a sample", () => {
    useStartMappingStore.setState({ currentModelType: ModelType.IMAGERY });
    (useGetAPIBaseModels as any).mockReturnValue({
      data: { results: [apiModel("freetown-trees")] },
      isSuccess: true,
    });
    (useGetFeaturesToMap as any).mockReturnValue({
      data: { results: [{ slug: "trees", default_model: "bogota-trees" }] },
      isPending: false,
      errorUpdateCount: 0,
    });
    const { result } = renderHook(() =>
      useImageryMappingModel({
        feature: "trees",
        confidence: 0.7,
        selectedModel: null,
        allowUnpinned: true,
      }),
    );
    expect(result.current.mappingModelId).toBeNull();
    expect(result.current.hasNoModelsForFeature).toBe(false);
  });

  it("in Advanced mode, selects no model while failed categories refetch", () => {
    useStartMappingStore.setState({ currentModelType: ModelType.IMAGERY });
    (useGetAPIBaseModels as any).mockReturnValue({
      data: { results: [apiModel("freetown-trees")] },
      isSuccess: true,
    });
    (useGetFeaturesToMap as any).mockReturnValue({
      data: undefined,
      isPending: true,
      errorUpdateCount: 1,
    });
    const { result } = renderHook(() =>
      useImageryMappingModel({
        feature: "trees",
        confidence: 0.7,
        selectedModel: null,
        allowUnpinned: true,
      }),
    );
    expect(result.current.mappingModelId).toBeNull();
    expect(result.current.modelsReady).toBe(true);
  });

  it("falls back to the first pinned model when the default isn't pinned", () => {
    useStartMappingStore.setState({ currentModelType: ModelType.IMAGERY });
    (useGetAPIBaseModels as any).mockReturnValue({
      data: { results: [apiModel("freetown-trees")] },
      isSuccess: true,
    });
    (useGetFeaturesToMap as any).mockReturnValue({
      data: { results: [{ slug: "trees", default_model: "bogota-trees" }] },
      isPending: false,
      errorUpdateCount: 0,
    });
    const { result } = renderHook(() =>
      useImageryMappingModel({
        feature: "trees",
        confidence: 0.7,
        selectedModel: null,
      }),
    );
    expect(result.current.mappingModelId).toBe("freetown-trees");
  });

  it("uses the first pinned model while failed categories refetch", () => {
    useStartMappingStore.setState({ currentModelType: ModelType.IMAGERY });
    (useGetAPIBaseModels as any).mockReturnValue({
      data: { results: [apiModel("freetown-trees")] },
      isSuccess: true,
    });
    (useGetFeaturesToMap as any).mockReturnValue({
      data: undefined,
      isPending: true,
      errorUpdateCount: 1,
    });
    const { result } = renderHook(() =>
      useImageryMappingModel({
        feature: "trees",
        confidence: 0.7,
        selectedModel: null,
      }),
    );
    expect(result.current.mappingModelId).toBe("freetown-trees");
    expect(result.current.modelsReady).toBe(true);
  });

  it("in Basic mode, falls back to a sample when the kept model is for another feature", () => {
    useStartMappingStore.setState({ currentModelType: ModelType.IMAGERY });
    (useGetAPIBaseModels as any).mockReturnValue({
      data: { results: [apiModel("freetown-trees")] },
      isSuccess: true,
    });
    const { result } = renderHook(() =>
      useImageryMappingModel({
        feature: "trees",
        confidence: 0.7,
        selectedModel: null,
        selectedModelId: "lundai-convnext-buildings",
      }),
    );
    expect(result.current.mappingModelId).toBe("freetown-trees");
    expect(result.current.hasNoModelsForFeature).toBe(false);
  });

  it("reports a missing model when the picked one is nowhere to be found", () => {
    useStartMappingStore.setState({ currentModelType: ModelType.IMAGERY });
    (useGetAPIBaseModels as any).mockReturnValue({
      data: { results: [apiModel("freetown-trees")] },
      isSuccess: true,
    });
    const { result } = renderHook(() =>
      useImageryMappingModel({
        feature: "trees",
        confidence: 0.7,
        selectedModel: null,
        selectedModelId: "gone-trees",
        allowUnpinned: true,
      }),
    );
    expect(result.current.mappingModelId).toBeNull();
    expect(result.current.hasNoModelsForFeature).toBe(true);
  });

  it("waits for the categories before choosing a model", () => {
    useStartMappingStore.setState({ currentModelType: ModelType.IMAGERY });
    (useGetAPIBaseModels as any).mockReturnValue({
      data: { results: [apiModel("freetown-trees")] },
      isSuccess: true,
    });
    (useGetFeaturesToMap as any).mockReturnValue({
      data: undefined,
      isPending: true,
      errorUpdateCount: 0,
    });
    const { result } = renderHook(() =>
      useImageryMappingModel({
        feature: "trees",
        confidence: 0.7,
        selectedModel: null,
      }),
    );
    expect(result.current.mappingModelId).toBeNull();
    expect(result.current.modelsReady).toBe(false);
    expect(result.current.hasNoModelsForFeature).toBe(false);
  });

  it("should return selectedModel in DEMO mode", () => {
    const { result } = renderHook(() =>
      useImageryMappingModel({
        feature: "buildings",
        confidence: 0.8,
        selectedModel: mockSelectedModel,
      }),
    );

    expect(result.current.modelForMapping).toBe(mockSelectedModel);
    expect(result.current.mappingModelId).toBe("stac-model-1");
    expect(result.current.modelUri).toBe("s3://models/stac-model-1.pt");
    expect(result.current.hasNoModelsForFeature).toBe(false);
    expect(result.current.paramValues).toEqual({
      confidence_threshold: 0.8,
    });
  });

  it("should resolve first API model in IMAGERY mode", () => {
    useStartMappingStore.setState({ currentModelType: ModelType.IMAGERY });

    const mockApiModel = {
      stac_item_id: "api-imagery-model-1",
      stac: {
        id: "api-imagery-model-1",
        properties: {
          "mlm:name": "API Model",
          "mlm:hyperparameters": {},
          "fair:hyperparameters_spec": [],
        },
        assets: {
          model: { href: "s3://models/api-model.pt" },
        },
      },
    };

    (useGetAPIBaseModels as any).mockReturnValue({
      data: { results: [mockApiModel] },
      isSuccess: true,
    });

    const { result } = renderHook(() =>
      useImageryMappingModel({
        feature: "buildings",
        confidence: 0.7,
        selectedModel: mockSelectedModel,
      }),
    );

    expect(result.current.modelForMapping).toBe(mockApiModel.stac);
    expect(result.current.mappingModelId).toBe("api-imagery-model-1");
    expect(result.current.imageryModelId).toBe("api-imagery-model-1");
    expect(result.current.modelUri).toBe("s3://models/api-model.pt");
    expect(result.current.hasNoModelsForFeature).toBe(false);
  });

  it("keeps the default pinned model when its ID is written to the URL", () => {
    useStartMappingStore.setState({ currentModelType: ModelType.IMAGERY });
    vi.mocked(useGetAPIBaseModels).mockReturnValue({
      data: {
        results: [{ stac_item_id: "stac-model-1", stac: mockSelectedModel }],
      },
      isSuccess: true,
    } as ReturnType<typeof useGetAPIBaseModels>);
    vi.mocked(useGetAllAPIBaseModels).mockReturnValue({
      data: undefined,
      isSuccess: false,
    } as ReturnType<typeof useGetAllAPIBaseModels>);
    vi.mocked(useGetAllAPILocalModels).mockReturnValue({
      data: undefined,
      isSuccess: false,
    } as ReturnType<typeof useGetAllAPILocalModels>);

    const { result, rerender } = renderHook(
      ({ selectedModelId }: { selectedModelId: string | null }) =>
        useImageryMappingModel({
          feature: "buildings",
          confidence: 0.7,
          selectedModel: mockSelectedModel,
          selectedModelId,
        }),
      { initialProps: { selectedModelId: null as string | null } },
    );
    expect(result.current.modelForMapping).toBe(mockSelectedModel);
    rerender({ selectedModelId: "stac-model-1" });
    expect(result.current.modelForMapping).toBe(mockSelectedModel);
    expect(result.current.modelsReady).toBe(true);
    expect(useGetAllAPIBaseModels).toHaveBeenLastCalledWith("buildings", false);
  });

  it("should use the explicitly selected imagery model", () => {
    useStartMappingStore.setState({ currentModelType: ModelType.IMAGERY });

    const defaultModel = {
      stac_item_id: "default-model",
      stac: mockSelectedModel,
    };
    const selectedImageryModel = {
      stac_item_id: "selected-model",
      stac: { ...mockSelectedModel, id: "selected-model" },
    };

    vi.mocked(useGetAPIBaseModels).mockReturnValue({
      data: { results: [defaultModel] },
      isSuccess: true,
    } as ReturnType<typeof useGetAPIBaseModels>);
    vi.mocked(useGetAllAPIBaseModels).mockReturnValue({
      data: { results: [defaultModel, selectedImageryModel] },
      isSuccess: true,
    } as ReturnType<typeof useGetAllAPIBaseModels>);

    const { result } = renderHook(() =>
      useImageryMappingModel({
        feature: "buildings",
        confidence: 0.7,
        selectedModel: mockSelectedModel,
        selectedModelId: "selected-model",
        allowUnpinned: true,
      }),
    );

    expect(result.current.modelForMapping).toBe(selectedImageryModel.stac);
    expect(result.current.mappingModelId).toBe("selected-model");
    expect(result.current.imageryModelId).toBe("selected-model");
  });

  it("should use the API model ID when an API STAC item has no ID", () => {
    useStartMappingStore.setState({ currentModelType: ModelType.IMAGERY });

    const modelWithoutId = {
      stac_item_id: "model-without-id",
      stac: { ...mockSelectedModel, id: undefined },
    };

    (useGetAPIBaseModels as any).mockReturnValue({
      data: { results: [modelWithoutId] },
      isSuccess: true,
    });

    const { result } = renderHook(() =>
      useImageryMappingModel({
        feature: "buildings",
        confidence: 0.7,
        selectedModel: mockSelectedModel,
      }),
    );

    expect(result.current.mappingModelId).toBe("model-without-id");
  });

  it("should set hasNoModelsForFeature to true when in IMAGERY mode and no compatible models are found", () => {
    useStartMappingStore.setState({ currentModelType: ModelType.IMAGERY });

    (useGetAPIBaseModels as any).mockReturnValue({
      data: { results: [] },
      isSuccess: true,
    });
    (useGetAPILocalModels as any).mockReturnValue({
      data: { results: [] },
      isSuccess: true,
    });

    const { result } = renderHook(() =>
      useImageryMappingModel({
        feature: "unknown-feature",
        confidence: 0.7,
        selectedModel: mockSelectedModel,
      }),
    );

    expect(result.current.modelForMapping).toBeNull();
    expect(result.current.hasNoModelsForFeature).toBe(true);
  });
});

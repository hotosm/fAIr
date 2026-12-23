import { ModelType } from "@/enums";
import {
  useGetAllAPIBaseModels,
  useGetAllAPILocalModels,
  useGetAPIBaseModels,
  useGetAPILocalModels,
  useGetFeaturesToMap,
} from "@/features/try-fair/api/features-to-map";
import {
  getInferenceParams,
  type BaseModelStacItem,
} from "@/features/try-fair/api/stac";
import { useStartMappingStore } from "@/features/try-fair/utils/start-mapping-store";
import { useMemo } from "react";

type UseImageryMappingModelOptions = {
  feature: string;
  confidence: number;
  selectedModel: BaseModelStacItem | null;
  /** The stac_item_id of the model in the link or picked in the Advanced picker. */
  selectedModelId?: string | null;
  allowUnpinned?: boolean;
};

/**
 * Resolves the model used for a mapping run.
 *
 * Imagery mode: the model named by the link or the Advanced picker
 * (selectedModelId) is used when it is a sample; Advanced also accepts any
 * model of that feature. With no model named, the category's default when it
 * is a sample. Basic mode, which has no model picker, also falls back to the
 * default and then the first sample when the named model is not a sample;
 * Advanced leaves the choice to the user.
 * Demo mode: uses the model selected from the STAC catalogue.
 */
export const useImageryMappingModel = ({
  feature,
  confidence,
  selectedModel,
  selectedModelId,
  allowUnpinned = false,
}: UseImageryMappingModelOptions) => {
  const currentModelType = useStartMappingStore(
    (state) => state.currentModelType,
  );
  const isImageryMode = currentModelType === ModelType.IMAGERY;
  const pinnedBase = useGetAPIBaseModels(feature, isImageryMode);
  const pinnedLocal = useGetAPILocalModels(feature, isImageryMode);
  const pinnedModels = [
    ...(pinnedBase.data?.results ?? []),
    ...(pinnedLocal.data?.results ?? []),
  ];
  const categories = useGetFeaturesToMap();
  const categoriesPending =
    categories.isPending && categories.errorUpdateCount === 0;
  const defaultModelId = categories.data?.results.find(
    (category) => category.slug === feature,
  )?.default_model;
  const firstPinned = categoriesPending
    ? undefined
    : (pinnedModels.find((model) => model.stac_item_id === defaultModelId) ??
      (allowUnpinned ? undefined : pinnedModels[0]));
  const pinnedModel =
    (selectedModelId
      ? pinnedModels.find((model) => model.stac_item_id === selectedModelId)
      : firstPinned) ?? (!allowUnpinned ? firstPinned : undefined);
  const needsUnpinnedModel =
    allowUnpinned && Boolean(selectedModelId) && !pinnedModel;
  const allBase = useGetAllAPIBaseModels(
    feature,
    isImageryMode && needsUnpinnedModel,
  );
  const allLocal = useGetAllAPILocalModels(
    feature,
    isImageryMode && needsUnpinnedModel,
  );
  const imageryModel =
    pinnedModel ??
    (allowUnpinned && selectedModelId
      ? [
          ...(allBase.data?.results ?? []),
          ...(allLocal.data?.results ?? []),
        ].find((model) => model.stac_item_id === selectedModelId)
      : null);
  const modelsReady =
    !isImageryMode ||
    Boolean(imageryModel) ||
    (needsUnpinnedModel
      ? allBase.isSuccess && allLocal.isSuccess
      : pinnedBase.isSuccess && pinnedLocal.isSuccess && !categoriesPending);

  const modelForMapping = isImageryMode
    ? (imageryModel?.stac ?? null)
    : selectedModel;
  const mappingModelId = isImageryMode
    ? (imageryModel?.stac_item_id ?? null)
    : (selectedModel?.id ?? null);
  // Advanced with samples but no pick is not a missing model: the user picks one.
  const hasNoModelsForFeature =
    isImageryMode &&
    modelsReady &&
    !imageryModel &&
    (Boolean(selectedModelId) || pinnedModels.length === 0);
  const inferenceParams = useMemo(
    () => (modelForMapping ? getInferenceParams(modelForMapping) : []),
    [modelForMapping],
  );
  const paramValues = useMemo(() => {
    const values: Record<string, number | string | boolean> = {
      confidence_threshold: confidence,
    };
    inferenceParams.forEach(({ key, spec }) => {
      if (key !== "confidence_threshold") {
        values[key] = spec.default;
      }
    });
    return values;
  }, [confidence, inferenceParams]);

  return {
    modelsReady,
    modelForMapping,
    mappingModelId,
    imageryModelId: isImageryMode ? mappingModelId : null,
    modelUri: modelForMapping?.assets.model?.href,
    hasNoModelsForFeature,
    inferenceParams,
    paramValues,
  };
};

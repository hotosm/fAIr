import {
  ModelType,
  TileServiceType,
  TryFairMapOutputType,
  TryFairResolution,
} from "@/enums";
import {
  parseAsBoolean,
  parseAsFloat,
  parseAsJson,
  parseAsString,
  useQueryStates,
} from "nuqs";
import {
  useStacBaseModels,
  useStacLocalModels,
} from "@/features/try-fair/hooks/use-base-models";
import { useCallback, useEffect, useMemo } from "react";
import {
  useGetAPIBaseModelById,
  useGetAPILocalModelById,
  useGetFeaturesToMap,
} from "@/features/try-fair/api/features-to-map";
import { getSelectedModel } from "@/features/try-fair/utils/models";
import { getInferenceParams } from "@/features/try-fair/api/stac";
import {
  DEFAULT_GEOJSON_SOURCE,
  type GeoJSONSource,
  isHttpsUrl,
  isUploadUrl,
} from "@/features/try-fair/utils/model-inputs";
import {
  TRY_FAIR_RESOLUTION_ZOOM,
  getModelDefaultResolution,
  getResolutionForZoom,
  getModelZoom,
} from "@/features/try-fair/utils/common";

const VALID_OUTPUTS = Object.values(TryFairMapOutputType) as string[];
const VALID_RESOLUTIONS = Object.values(TryFairResolution) as string[];

/** Default values for all Try fAIr parameters. */
export const TRY_FAIR_PARAM_DEFAULTS = {
  output: TryFairMapOutputType.POLYGON,
  resolution: TryFairResolution.MID,
  confidence: 0.7,
  feature: "buildings",
  mode: ModelType.DEMO,
  mappingMode: "basic" as const,
} as const;

export type MappingModeType = "basic" | "advanced";
export type InferenceParamValues = Record<string, number | string | boolean>;

const parseInferenceParamValues = (
  value: unknown,
): InferenceParamValues | null => {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;

  const isValid = Object.values(value).every(
    (entry) =>
      typeof entry === "string" ||
      typeof entry === "boolean" ||
      (typeof entry === "number" && Number.isFinite(entry)),
  );

  return isValid ? (value as InferenceParamValues) : null;
};

const parseArea = (value: string | null): [number, number] | null => {
  const parts = (value ?? "").split(",");
  const [lng, lat] = parts.map((part) => (part.trim() ? Number(part) : NaN));
  return parts.length === 2 && Math.abs(lng) <= 180 && Math.abs(lat) <= 90
    ? [lng, lat]
    : null;
};

/**
 * Mapping mode is a user preference, so it's persisted to localStorage in
 * addition to the URL param. This is what keeps it stable across the profile
 * pages, whose nav links don't carry the query string (and across reloads).
 */
const MAPPING_MODE_STORAGE_KEY = "fair-mapping-mode";

const readStoredMappingMode = (): MappingModeType | null => {
  try {
    const stored = localStorage.getItem(MAPPING_MODE_STORAGE_KEY);
    return stored === "advanced" || stored === "basic" ? stored : null;
  } catch {
    return null;
  }
};

const writeStoredMappingMode = (mode: MappingModeType) => {
  try {
    localStorage.setItem(MAPPING_MODE_STORAGE_KEY, mode);
  } catch {
    // Ignore (private mode / storage disabled) — the URL param still works.
  }
};

const parseInputImagery = (value: unknown): Record<string, string> | null =>
  value &&
  typeof value === "object" &&
  !Array.isArray(value) &&
  Object.values(value).every((url) => typeof url === "string")
    ? (value as Record<string, string>)
    : null;

const isOSMTags = (value: unknown) =>
  value === undefined ||
  (Boolean(value) &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    Object.keys(value as object).length > 0 &&
    Object.values(value as object).every(
      (values) =>
        Array.isArray(values) &&
        values.length > 0 &&
        values.every((tag) => typeof tag === "string"),
    ));

export const isGeoJSONSource = (source: unknown): source is GeoJSONSource => {
  if (!source || typeof source !== "object") return false;
  const value = source as Record<string, unknown>;
  switch (value.source) {
    case "raw-data":
    case "postpass":
      return isOSMTags(value.tags);
    case "map-request":
      return Number.isInteger(value.id) && typeof value.name === "string";
    case "link":
      return typeof value.url === "string" && isHttpsUrl(value.url);
    case "file":
      return (
        typeof value.url === "string" &&
        typeof value.name === "string" &&
        isUploadUrl(value.url)
      );
    default:
      return false;
  }
};

const parseInputSources = (
  value: unknown,
): Record<string, GeoJSONSource> | null =>
  value &&
  typeof value === "object" &&
  !Array.isArray(value) &&
  Object.values(value).every(isGeoJSONSource)
    ? (value as Record<string, GeoJSONSource>)
    : null;

/** Values set in Advanced Settings: a zoom, and model parameters by key. */
export type AdvancedSettings = {
  resolution?: number;
  params: Record<string, number | string | boolean>;
};

/**
 * Persists the Try fAIr sidebar UI state in URL search params via nuqs.
 *
 * Params:
 *   model          — model ID; when absent, the buildings category's default model
 *   output         — visualization type: "polygon" | "points" | "cluster"
 *   resolution     : zoom resolution: "low" | "mid" | "high", or a zoom level from Advanced Settings
 *   confidence     — confidence threshold (0–1), e.g. 0.5
 *   feature        — feature category; when absent, the linked model's category, else buildings
 *   mode           — whether model demo imagery or user-selected imagery is active
 *   imagery        — custom imagery tile URL (never a bbox)
 *   imageryType    — selected custom imagery service type
 *   oamItem        — OpenAerialMap item ID; its URL and bbox are hydrated on load
 *   inputImagery   : tile URLs of the model inputs after the first, by input name
 *   inputSources   : where each GeoJSON input of the model comes from, by parameter key
 *   chooseLocation — boolean indicating whether the change location imagery modal is open
 *   params         — advanced inference parameter overrides
 *   area           : grid centre as lng,lat
 */
export const useTryFairParams = () => {
  const [params, setParams] = useQueryStates(
    {
      model: parseAsString,
      output: parseAsString.withDefault(TRY_FAIR_PARAM_DEFAULTS.output),
      resolution: parseAsString,
      confidence: parseAsFloat,
      feature: parseAsString,
      mode: parseAsString.withDefault(TRY_FAIR_PARAM_DEFAULTS.mode),
      // Nullable (no default) so an absent param can fall back to the
      // persisted preference rather than always resetting to "basic".
      mappingMode: parseAsString,
      imagery: parseAsString,
      imageryType: parseAsString,
      oamItem: parseAsString,
      inputImagery: parseAsJson<Record<string, string>>(parseInputImagery),
      inputSources:
        parseAsJson<Record<string, GeoJSONSource>>(parseInputSources),
      chooseLocation: parseAsBoolean.withDefault(false),
      selectedModelId: parseAsString,
      params: parseAsJson<InferenceParamValues>(parseInferenceParamValues),
      area: parseAsString,
    },
    { history: "replace" },
  );

  // URL param wins when present; otherwise fall back to the persisted
  // preference so the mode survives profile navigation and reloads.
  const mappingMode: MappingModeType =
    params.mappingMode === "advanced"
      ? "advanced"
      : params.mappingMode === "basic"
        ? "basic"
        : (readStoredMappingMode() ?? "basic");

  const { models: allModels, loading: stacBaseLoading } = useStacBaseModels();
  const { models: localModels, loading: stacLocalLoading } =
    useStacLocalModels();

  const models = useMemo(
    () => [...allModels, ...localModels],
    [allModels, localModels],
  );

  const categories = useGetFeaturesToMap();
  const categoriesPending =
    categories.isPending && categories.errorUpdateCount === 0;
  const categoryDefault = (slug: string) => {
    const id = categories.data?.results.find(
      (category) => category.slug === slug,
    )?.default_model;
    return !categoriesPending && id && models.some((model) => model.id === id)
      ? id
      : null;
  };
  const defaultModelId = categoryDefault(TRY_FAIR_PARAM_DEFAULTS.feature);
  const modelId = params.model ?? defaultModelId;

  const pinnedModel = getSelectedModel(models, modelId);
  // The link's model can be absent from the samples.
  const needsSelectedModel =
    !stacBaseLoading && !stacLocalLoading && !pinnedModel && Boolean(modelId);
  const baseLookup = useGetAPIBaseModelById(modelId, needsSelectedModel);
  // Local-model STAC items lack fair:category; their API rows carry it.
  const localLookup = useGetAPILocalModelById(
    modelId,
    needsSelectedModel ||
      (!params.feature &&
        localModels.some((model) => model.id === pinnedModel?.id)),
  );
  const linkedModels = [
    ...(baseLookup.data?.results ?? []),
    ...(localLookup.data?.results ?? []),
  ];
  const linkedModelLoading =
    baseLookup.isLoading ||
    localLookup.isLoading ||
    ((!params.feature || !params.model) &&
      (stacBaseLoading || stacLocalLoading)) ||
    (!params.model && categoriesPending);
  const linkedModelProblem = () => {
    if (!needsSelectedModel) return null;
    if (baseLookup.isLoadingError || localLookup.isLoadingError) {
      return "failed";
    }
    const lookedUp = baseLookup.isSuccess && localLookup.isSuccess;
    return lookedUp && linkedModels.length === 0 ? "not-found" : null;
  };
  const selectedModel =
    pinnedModel ??
    linkedModels.find((model) => model.stac_item_id === modelId)?.stac ??
    (mappingMode === "basic" && linkedModelProblem() === "not-found"
      ? getSelectedModel(
          models,
          categoryDefault(params.feature ?? TRY_FAIR_PARAM_DEFAULTS.feature) ??
            defaultModelId,
        )
      : null);
  const feature =
    params.feature ??
    linkedModels.find((model) => model.stac_item_id === selectedModel?.id)
      ?.category ??
    selectedModel?.properties["fair:category"] ??
    TRY_FAIR_PARAM_DEFAULTS.feature;

  const inferenceParams = useMemo(
    () => (selectedModel ? getInferenceParams(selectedModel) : []),
    [selectedModel],
  );

  const defaultConfidence = useMemo(() => {
    const confidenceParam = inferenceParams.find(
      (param) => param.key === "confidence_threshold",
    );
    if (confidenceParam && typeof confidenceParam.spec.default === "number") {
      return confidenceParam.spec.default;
    }
    return TRY_FAIR_PARAM_DEFAULTS.confidence;
  }, [inferenceParams]);

  const outputType = VALID_OUTPUTS.includes(params.output)
    ? (params.output as TryFairMapOutputType)
    : TryFairMapOutputType.POINTS;

  const defaultResolution = getModelDefaultResolution(selectedModel);
  const modelZoom = getModelZoom(selectedModel);
  // A preset, or a zoom set in Advanced Settings, within the model's range; a zoom matching a preset reads as that preset.
  const zoom =
    params.resolution !== null && VALID_RESOLUTIONS.includes(params.resolution)
      ? TRY_FAIR_RESOLUTION_ZOOM[params.resolution as TryFairResolution]
      : Number(params.resolution);
  const resolution: TryFairResolution | number =
    Number.isInteger(zoom) && zoom >= modelZoom.min && zoom <= modelZoom.max
      ? getResolutionForZoom(zoom)
      : defaultResolution;

  const confidence = params.confidence ?? defaultConfidence;

  const mode =
    params.mode === ModelType.IMAGERY ? ModelType.IMAGERY : ModelType.DEMO;

  const imageryTileServiceType = Object.values(TileServiceType).includes(
    params.imageryType as TileServiceType,
  )
    ? (params.imageryType as TileServiceType)
    : null;

  const isParametersDefault =
    resolution === defaultResolution &&
    (params.confidence === null || params.confidence === defaultConfidence);

  const resetParameters = () =>
    setParams({
      resolution: null,
      confidence: defaultConfidence,
    });

  const setParameterOverride = useCallback(
    (key: string, value: number | string | boolean) =>
      setParams((current) => ({
        params: { ...(current.params ?? {}), [key]: value },
      })),
    [setParams],
  );

  /** Applies Advanced Settings in one URL update, so one value never overwrites another. */
  const applySettings = useCallback(
    ({
      resolution,
      params: { confidence_threshold: confidence, ...overrides },
    }: AdvancedSettings) =>
      setParams((current) => ({
        ...(resolution !== undefined && { resolution: String(resolution) }),
        ...(confidence !== undefined && { confidence: Number(confidence) }),
        ...(Object.keys(overrides).length > 0 && {
          params: { ...(current.params ?? {}), ...overrides },
        }),
      })),
    [setParams],
  );

  const setArea = useCallback(
    ([lng, lat]: [number, number]) =>
      setParams({ area: `${lng.toFixed(6)},${lat.toFixed(6)}` }),
    [setParams],
  );

  const resetParameterOverrides = useCallback(
    () => setParams({ params: null }),
    [setParams],
  );

  return {
    area: parseArea(params.area),
    setArea,
    /** Complete URL-backed state, including effective defaults and preferences. */
    urlState: {
      ...params,
      model: modelId,
      feature,
      output: outputType,
      resolution: String(resolution),
      confidence,
      mode,
      mappingMode,
    },
    modelId,
    /** The link names no model, so the page shows the default sample. */
    isDefaultModel: !params.model,
    selectedModelId: params.selectedModelId ?? params.model,
    selectedModel,
    inferenceParams,
    outputType,
    resolution,
    confidence,
    feature,
    mode,
    mappingMode,
    imageryUrl: params.imagery,
    imageryTileServiceType,
    oamItemId: params.oamItem,
    inputImagery: params.inputImagery ?? {},
    inputSources: params.inputSources ?? {},
    chooseLocation: params.chooseLocation,
    parameterOverrides: params.params ?? {},

    /** Restores a saved run's params. The mapping mode is left as it is: it's
     *  the user's preference, so reopening an older run (e.g. one made in
     *  basic mode) must not switch them out of advanced mode. */
    restoreParams: ({
      mappingMode: _mappingMode,
      ...snapshot
    }: typeof params) => setParams(snapshot),
    /** A user's own pick adds a history entry, so Back returns to the previous model. */
    pickModel: (id: string) => setParams({ model: id }, { history: "push" }),
    setModelId: (id: string) => setParams({ model: id }),
    setSelectedModelId: (id: string | null) =>
      setParams({ selectedModelId: id }),
    setOutputType: (type: TryFairMapOutputType) => setParams({ output: type }),
    setResolution: (res: TryFairResolution | number) =>
      setParams({ resolution: String(res) }),
    setConfidence: (val: number | null) => setParams({ confidence: val }),
    setParameterOverride,
    applySettings,
    resetParameterOverrides,
    setFeature: (feature: string) => setParams({ feature }),
    setMode: (mode: ModelType) => setParams({ mode }),
    setMappingMode: (mappingMode: MappingModeType) => {
      writeStoredMappingMode(mappingMode);
      setParams({ mappingMode });
    },
    setInputImagery: (name: string, url: string) =>
      setParams((current) => ({
        inputImagery: { ...(current.inputImagery ?? {}), [name]: url },
      })),
    setInputSource: (key: string, source: GeoJSONSource) =>
      setParams((current) => {
        const { [key]: _previous, ...others } = current.inputSources ?? {};
        const next =
          JSON.stringify(source) === JSON.stringify(DEFAULT_GEOJSON_SOURCE)
            ? others
            : { ...others, [key]: source };
        return { inputSources: Object.keys(next).length > 0 ? next : null };
      }),
    setChooseLocation: (show: boolean) =>
      setParams({ chooseLocation: show ? true : null }),
    setImagery: ({
      url,
      tileServiceType,
      oamItemId,
    }: {
      url: string | null;
      tileServiceType: TileServiceType | null;
      oamItemId: string | null;
    }) =>
      setParams({
        imagery: url,
        imageryType: tileServiceType,
        oamItem: oamItemId,
        inputImagery: null,
      }),

    /** Atomically switches to imagery mode and persists all imagery params in
     *  one `setParams` call, preventing the intermediate render where
     *  `mode=imagery` but the imagery URL hasn't been written yet. */
    setImageryMode: ({
      url,
      tileServiceType,
      oamItemId,
    }: {
      url: string | null;
      tileServiceType: TileServiceType | null;
      oamItemId: string | null;
    }) =>
      setParams({
        mode: ModelType.IMAGERY,
        imagery: url,
        imageryType: tileServiceType,
        oamItem: oamItemId,
        inputImagery: null,
      }),

    isParametersDefault,
    linkedModelLoading,
    linkedModelProblem: linkedModelProblem(),
    categoriesFailed:
      categories.errorUpdateCount > 0 && categories.data === undefined,
    categoriesError: categories.error,
    resetParameters,
  };
};

/** Writes the default sample into the link, so a copied link keeps showing it. */
export const useDefaultSampleInLink = ({
  isDefaultModel,
  mode,
  loading,
  sampleId,
  setModelId,
}: {
  isDefaultModel: boolean;
  mode: ModelType;
  loading: boolean;
  sampleId: string | null;
  setModelId: (id: string) => void;
}) => {
  const id =
    isDefaultModel && mode === ModelType.DEMO && !loading ? sampleId : null;
  useEffect(() => {
    if (id) setModelId(id);
  }, [id, setModelId]);
};

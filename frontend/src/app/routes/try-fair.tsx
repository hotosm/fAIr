import { Head } from "@/components/seo";
import { TRY_FAIR_PAGE_CONTENT } from "@/constants/ui-contents/try-fair-contents";
import {
  ImagerySource,
  ModelType,
  SHOELACE_SIZES,
  TryFairMapOutputType,
  TryFairResolution,
} from "@/enums";
import { TryFairMap } from "@/features/try-fair/components/map/try-fair-map";
import { TryFairSidebar } from "@/features/try-fair/components/try-fair-sidebar";
import { ModelPickerContent } from "@/features/try-fair/components/model-picker-modal";
import { useMapInstance } from "@/hooks/use-map-instance";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  useDefaultSampleInLink,
  useTryFairParams,
} from "@/features/try-fair/hooks/use-try-fair-params";
import {
  useStacBaseModels,
  useStacLocalModels,
  useStacModelItem,
} from "@/features/try-fair/hooks/use-base-models";
import { useResultsBesideLegend } from "@/features/try-fair/hooks/use-results-beside-legend";
import { BBOX, Feature } from "@/types";
import { lngLatToTileCoords } from "@/features/try-fair/utils/tile-math";
import type { PreviewArea } from "@/features/try-fair/components/imagery/model-input-preview-map";
import { MapLargeAreaModal } from "@/features/try-fair/components/start-mapping/map-large-area-modal";
import { useFairPredict } from "@/features/try-fair/hooks/use-fair-predict";
import { countPredictionRun } from "@/features/try-fair/api/prediction-runs";
import { useTryFairImagery } from "@/features/try-fair/hooks/use-try-fair-imagery";
import { useImageryCountry } from "@/features/try-fair/hooks/use-imagery-country";
import { StartMappingTour } from "@/features/try-fair/components/start-mapping-tour";
import { useTourProgress } from "@/features/try-fair/hooks/use-tour-progress";
import { tourStepId, useTourStore } from "@/features/try-fair/utils/tour-store";
import {
  BaseModelStacItem,
  getInferenceParams,
} from "@/features/try-fair/api/stac";
import { useImageryMappingModel } from "@/features/try-fair/hooks/use-imagery-mapping-model";
import useScreenSize from "@/hooks/use-screen-size";
import {
  MAP_ABOVE_SHEET_STYLE,
  MapBottomSheet,
} from "@/components/ui/drawer/map-bottom-sheet";
import { mapFitPadding } from "@/features/try-fair/utils/map-fit-padding";
import {
  isSetupApplied,
  useSetupTourImagery,
} from "@/features/try-fair/hooks/use-setup-tour-imagery";
import { useKeepHistoryAcrossSignIn } from "@/features/try-fair/hooks/use-keep-history-across-sign-in";
import { useClearOnHistoryNavigation } from "@/features/try-fair/hooks/use-clear-on-history-navigation";
import { useOpenPickerOnLanding } from "@/features/try-fair/hooks/use-open-picker-on-landing";
import type { MapUnavailableReason } from "@/features/try-fair/components/map-unavailable-notice";
import { cleanFeatureLabel } from "@/features/try-fair/utils/common";
import { MobileMapToolbar } from "@/features/try-fair/components/mobile/mobile-map-toolbar";
import {
  getModelDefaultResolution,
  getSecondaryImagery,
  imageryKeptOnModelSwitch,
  inputLabel,
  keptGridCenter,
  type KeptView,
  resolutionKeptOnModelSwitch,
  getModelOutputType,
  hasPolygonOutput,
  predictErrorMessage,
  overridesMatchDefaults,
} from "@/features/try-fair/utils/common";
import { Dialog } from "@/components/ui/dialog";
import { useDialog } from "@/hooks/use-dialog";
import { AdvancedModelPickerContent } from "@/features/try-fair/components/model-picker/advanced-model-picker-dialog";
import { ImageryLocationDialog } from "@/features/try-fair/components/imagery/imagery-location-modal";
import {
  DEFAULT_GEOJSON_SOURCE,
  type GeoJSONSource,
  getGeoJSONInputs,
} from "@/features/try-fair/utils/model-inputs";
import {
  imageryInputLabel,
  imagerySourceName,
  modelInputSubtext,
  sampleImageryRow,
  customImageryRow,
  shortImageryTitle,
} from "@/features/try-fair/utils/model-input-names";
import {
  type ModelInputSummary,
  tileThumbnailUrl,
} from "@/features/try-fair/components/model-input-row";
import { useStartMappingStore } from "@/features/try-fair/utils/start-mapping-store";
import { SignInPromptDialog } from "@/features/try-fair/components/modals/sign-in-prompt";
import type { ImagerySelection } from "@/features/try-fair/types/imagery-types";
import type { AreaFromFile } from "@/features/try-fair/utils/aoi-file";
import { MapLargeAreaRequestSuccess } from "@/features/try-fair/components/start-mapping/map-large-area-request-success-dialog";
import { useShallow } from "zustand/react/shallow";
import {
  getGeoJSONFeatureBounds,
  getTileServerTypeFromURL,
  showErrorToast,
  showWarningToast,
} from "@/utils";
import type { EvaluationArea } from "@/features/try-fair/components/model-picker/model-card-extras";
import {
  IMAGERY_COLLECTIONS,
  imageryItemKey,
  reverseGeocodeCountry,
} from "@/features/try-fair/api/hot-imagery";
import { useOAMItem } from "@/features/try-fair/hooks/use-oam-item";
import { useImageryFootprint } from "@/features/try-fair/hooks/use-imagery-footprint";
import { useRecentImageries } from "@/features/try-fair/hooks/use-recent-imageries";
import {
  imageryItemKeyFromUrl,
  inputImageryTileUrl,
  useAppliedImagerySelections,
  useModelInputMemory,
} from "@/features/try-fair/hooks/use-model-input-memory";
import type { RecentImageryEntry } from "@/features/try-fair/hooks/use-recent-imageries";
import { getPredictionClassStyle } from "@/features/try-fair/utils/prediction-classes";
import { useAuth } from "@/app/providers/auth-provider";
import { useParams } from "react-router-dom";
import { MappingProjectAutosave } from "@/features/try-fair/components/mapping-project-autosave";
import {
  PREDICTION_HISTORY_LIMIT,
  SAVED_PREDICTION_MAX_LENGTH,
} from "@/config";
import {
  appendPrediction,
  clearHistoryKeptInTab,
  getHistoryUrlParams,
  getSavedPrediction,
  readHistoryKeptInTab,
  restorePredictionHistory,
  savableHistory,
} from "@/features/try-fair/utils/prediction-history";
import { PredictionHistoryPanel } from "@/features/try-fair/components/prediction-history-panel";
import {
  FeatureFeedbackLayer,
  FeedbackSentModal,
  ProvideFeedbackModal,
  MobileResultsPanel,
  ResultsSummary,
  useFeatureFeedback,
  type FeatureFeedbackContext,
  useFeedbackFlow,
} from "@/features/feedback";
import { getDownloadData } from "@/features/try-fair/components/start-mapping/export-map-results";
import { geoJSONDowloader } from "@/utils/geo/geo-utils";
import type {
  MappingSnapshot,
  PredictionHistoryEntry,
  SavedUserState,
} from "@/features/try-fair/api/user-state";

// Resolved URLs differ on every run, so the dirty check compares the chosen sources.
const runSourcesOf = (sources: Record<string, GeoJSONSource>) =>
  Object.keys(sources).length > 0 ? { inputSources: sources } : {};

export const TryFairPage = ({
  initialProject,
}: {
  initialProject?: SavedUserState;
}) => {
  const [historyKeptInTab] = useState(() =>
    initialProject
      ? null
      : readHistoryKeptInTab(window.location.pathname + window.location.search),
  );
  const [predictionHistory, setPredictionHistory] = useState(
    () =>
      historyKeptInTab?.history ??
      restorePredictionHistory(initialProject, PREDICTION_HISTORY_LIMIT),
  );
  const [activePredictionId, setActivePredictionId] = useState<string | null>(
    () =>
      historyKeptInTab?.activeId ??
      initialProject?.state.active_prediction_id ??
      (initialProject?.state.prediction_result
        ? (predictionHistory[predictionHistory.length - 1]?.id ?? null)
        : null),
  );
  const [restoredSnapshot, setRestoredSnapshot] =
    useState<MappingSnapshot | null>(null);
  const [comparedId, setComparedId] = useState<string | null>(null);
  const activeEntry = predictionHistory.find(
    (entry) => entry.id === activePredictionId,
  );
  const comparedEntry = activeEntry
    ? predictionHistory.find((entry) => entry.id === comparedId)
    : undefined;
  const { data: comparedModel, isPending: comparedModelLoading } =
    useStacModelItem(comparedEntry?.snapshot.model.id);
  const comparedClassStyle = useMemo(
    () =>
      comparedModelLoading ? undefined : getPredictionClassStyle(comparedModel),
    [comparedModel, comparedModelLoading],
  );
  const showPredictionHistory = useStartMappingStore(
    (state) => state.showPredictionHistory,
  );
  const setShowPredictionHistory = useStartMappingStore(
    (state) => state.setShowPredictionHistory,
  );
  useEffect(
    () => () => setShowPredictionHistory(false),
    [setShowPredictionHistory],
  );

  const { map, mapContainerRef } = useMapInstance(
    false,
    false,
    "default",
    undefined,
    initialProject?.state.bbox,
  );
  const { isSmallViewport } = useScreenSize();
  const { isAuthenticated, user } = useAuth();
  const { pid: projectId } = useParams();
  const [hasSuccessfulPrediction, setHasSuccessfulPrediction] = useState(
    initialProject?.state.type === "mapping" || Boolean(historyKeptInTab),
  );

  useKeepHistoryAcrossSignIn(
    predictionHistory,
    activePredictionId,
    Boolean(initialProject),
  );

  const {
    showSigninModal,
    setShowSigninModal,
    downloadType,
    setDownloadType,
    setPredictions: setPredictionsInStore,
    setPredictionBBox: setPredictionBBoxInStore,
    setPredictionGridZoom: setPredictionGridZoomInStore,
    setOutputType: setOutputTypeInStore,
  } = useStartMappingStore(
    useShallow((state) => ({
      showSigninModal: state.showSigninModal,
      setShowSigninModal: state.setShowSigninModal,
      downloadType: state.downloadType,
      setDownloadType: state.setDownloadType,
      setPredictions: state.setPredictions,
      setPredictionBBox: state.setPredictionBBox,
      setPredictionGridZoom: state.setPredictionGridZoom,
      setOutputType: state.setOutputType,
    })),
  );
  const startTour = useTourStore((state) => state.start);
  // The samples picker waits for the tour offer's answer, so the offer has the keyboard first.
  const tourOfferAnswered = useTourStore((state) => state.welcomed);
  const isTourOnSidebarImagery = useTourStore(
    (state) =>
      state.path === "advanced" &&
      tourStepId(state.path, state.step) === "imagery",
  );

  const {
    urlState,
    restoreParams,
    modelId,
    selectedModel,
    selectedModelId,
    outputType,
    resolution,
    confidence,
    setModelId,
    pickModel,
    setSelectedModelId,
    setOutputType,
    setResolution,
    setConfidence,
    parameterOverrides,
    setParameterOverride,
    applySettings,
    resetParameterOverrides,
    feature,
    setFeature,
    mode,
    setMode,
    mappingMode,
    imageryUrl,
    imageryTileServiceType,
    oamItemId,
    inputImagery,
    setInputImagery,
    inputSources,
    setInputSource,
    setImagery,
    setImageryMode,
    chooseLocation,
    setChooseLocation,
    isParametersDefault: hasDefaultParameters,
    resetParameters,
    linkedModelLoading,
    linkedModelProblem,
    categoriesFailed,
    categoriesError,
    area,
    setArea,
    isDefaultModel,
  } = useTryFairParams();

  useDefaultSampleInLink({
    isDefaultModel,
    mode,
    loading: linkedModelLoading,
    sampleId: selectedModel?.id ?? null,
    setModelId,
  });

  useEffect(() => {
    if (categoriesFailed && categoriesError) {
      showErrorToast(
        categoriesError,
        "Couldn't load the model categories. Reload the page to try again.",
      );
    }
  }, [categoriesFailed, categoriesError]);

  useEffect(() => {
    if (linkedModelProblem === "failed") {
      showErrorToast(undefined, "Couldn't load the model in this link.");
    } else if (linkedModelProblem === "not-found") {
      showErrorToast(undefined, "The model in this link wasn't found.");
    }
  }, [linkedModelProblem]);

  const isChooseLocationOpen = Boolean(chooseLocation);

  const { recentImageries, addRecentImagery, clearRecentImageries } =
    useRecentImageries();

  const { models: allModels, loading: modelsLoading } = useStacBaseModels();
  const { models: localModels, loading: localModelLoading } =
    useStacLocalModels();

  const models = useMemo(
    () => [...allModels, ...localModels],
    [allModels, localModels],
  );

  const {
    selectedImagery,
    imageryBounds,
    imageryCenter: imageryBoundsCenter,
    predictionImageUri,
    setCurrentModelType,
    setSeletedImagery,
    tileLoading,
    tileServiceTypeValidity,
    tileserverURL,
    hasImagery,
  } = useTryFairImagery({
    selectedModel,
    mode,
    imageryUrl,
    imageryTileServiceType,
    oamItemId,
  });

  const {
    modelForMapping,
    modelsReady,
    mappingModelId,
    imageryModelId,
    modelUri,
    hasNoModelsForFeature,
    inferenceParams,
    paramValues: defaultParamValues,
  } = useImageryMappingModel({
    feature,
    confidence,
    selectedModel,
    selectedModelId,
    allowUnpinned: mappingMode === "advanced",
  });
  const predictionClassStyle = useMemo(
    () => getPredictionClassStyle(modelForMapping),
    [modelForMapping],
  );

  const modelPreview = modelForMapping?.properties["fair:preview"];
  const previewItemKey =
    mode === ModelType.DEMO && modelPreview
      ? imageryItemKeyFromUrl(modelPreview.imagery.url)
      : null;
  const { item: fetchedPreviewItem } = useOAMItem(previewItemKey);
  // The hook keeps the last item while the next one loads.
  const previewImageryItem =
    fetchedPreviewItem && imageryItemKey(fetchedPreviewItem) === previewItemKey
      ? fetchedPreviewItem
      : null;
  const { footprint: imageryFootprint, center: footprintCenter } =
    useImageryFootprint(
      mode === ModelType.DEMO
        ? previewImageryItem
        : selectedImagery?.source === ImagerySource.OPEN_AERIAL_MAP
          ? selectedImagery.item
          : null,
      imageryBoundsCenter,
    );
  // A sample opens at its own pinned place.
  const imageryCenter =
    mode === ModelType.DEMO ? imageryBoundsCenter : footprintCenter;
  const modelInputs = modelForMapping?.properties["mlm:input"] ?? [];
  const geoJSONInputs = useMemo(
    () => getGeoJSONInputs(modelForMapping),
    [modelForMapping],
  );
  const secondaryImageries = modelForMapping
    ? getSecondaryImagery(
        modelForMapping,
        predictionImageUri ?? "",
        inputImagery,
      )
    : [];
  const [secondaryImagery] = secondaryImageries;
  const preImageryUrl = secondaryImagery?.url ?? null;
  const preImageryLabels: [string, string] | undefined = secondaryImagery
    ? [inputLabel(secondaryImagery.input), inputLabel(modelInputs[0])]
    : undefined;

  // What the map shows for each input, as the selection the dialog reopens on.
  const primaryInputName = modelInputs[0]?.name ?? "";
  const primaryUrl =
    mode === ModelType.DEMO
      ? modelPreview?.imagery.url
      : selectedImagery?.source === ImagerySource.CUSTOM
        ? selectedImagery.tileUrl
        : undefined;
  const appliedSelections = useAppliedImagerySelections(
    Object.fromEntries([
      ...(primaryUrl ? [[primaryInputName, primaryUrl]] : []),
      ...secondaryImageries.map(({ input, url }) => [input.name, url]),
    ]),
  );
  const resolvedPrimary = appliedSelections[primaryInputName] ?? null;
  // Custom imagery keeps its own selection unless its URL shows a catalog item.
  const primaryApplied =
    selectedImagery &&
    (selectedImagery.source === ImagerySource.OPEN_AERIAL_MAP ||
      resolvedPrimary?.source !== ImagerySource.OPEN_AERIAL_MAP)
      ? selectedImagery
      : resolvedPrimary;
  // Custom imagery has no title, so its row names the place it shows, as the picker does.
  const customPlace = useImageryCountry(
    mode !== ModelType.DEMO && primaryApplied?.source === ImagerySource.CUSTOM
      ? primaryApplied.bounds
      : null,
  );

  useEffect(() => {
    if (linkedModelLoading) return;
    if (modelForMapping?.id && modelForMapping.id !== modelId) {
      setModelId(modelForMapping.id);
    }
  }, [linkedModelLoading, modelForMapping?.id, modelId, setModelId]);

  useEffect(() => {
    if (linkedModelLoading) return;
    if (imageryModelId && imageryModelId !== selectedModelId) {
      setSelectedModelId(imageryModelId);
    }
  }, [linkedModelLoading, imageryModelId, selectedModelId, setSelectedModelId]);

  // Holds the grid centre across a Models pick, and a shared link's `area` on open.
  const viewImageryKey =
    oamItemId ?? imageryUrl ?? (mode === ModelType.DEMO ? modelId : null);
  const [keptView, setKeptView] = useState<KeptView | null>(() =>
    area ? { imageryKey: viewImageryKey, center: area } : null,
  );
  useEffect(() => {
    if (keptView?.imageryKey === null && viewImageryKey) {
      setKeptView({ ...keptView, imageryKey: viewImageryKey });
    }
  }, [keptView, viewImageryKey]);
  const keptCenter = keptGridCenter(keptView, viewImageryKey);
  // Set as soon as main imagery is applied, so inputs applied with it in one go are remembered against it.
  const mainImageryRef = useRef(viewImageryKey);
  useEffect(() => {
    mainImageryRef.current = viewImageryKey;
  }, [viewImageryKey]);

  const [modelInputArea, setModelInputArea] = useState<Feature | null>(null);
  const [latestBBox, setLatestBBox] = useState<BBOX | null>(
    initialProject?.state.bbox ?? null,
  );
  const groundLatitude = latestBBox
    ? (latestBBox[1] + latestBBox[3]) / 2
    : (modelPreview?.center[1] ?? null);

  const [latestGridZoom, setLatestGridZoom] = useState<number | null>(
    initialProject?.state.zoom ?? null,
  );
  const paramValues = useMemo(
    () => ({ ...defaultParamValues, ...parameterOverrides }),
    [defaultParamValues, parameterOverrides],
  );
  const isParametersDefault =
    hasDefaultParameters &&
    overridesMatchDefaults(parameterOverrides, defaultParamValues);

  const previousMappingModel = useRef(initialProject?.state.model.id);
  useEffect(() => {
    if (!mappingModelId) return;
    if (
      previousMappingModel.current &&
      previousMappingModel.current !== mappingModelId
    ) {
      resetParameterOverrides();
    }
    previousMappingModel.current = mappingModelId;
  }, [mappingModelId, resetParameterOverrides]);

  // Keep the saved AOI centered while imagery metadata loads. A new imagery
  // selection releases this override and uses that imagery's normal center.
  const restoredCenter = useMemo<[number, number] | undefined>(() => {
    const saved = restoredSnapshot ?? initialProject?.state;
    if (!saved?.bbox) return undefined;
    const original = saved.url_params;
    const sameImagery = original
      ? mode === original.mode &&
        (mode !== ModelType.DEMO || modelId === original.model) &&
        imageryUrl === original.imagery &&
        oamItemId === original.oamItem
      : mode === ModelType.IMAGERY && imageryUrl === saved.imagery.url;
    if (!sameImagery) return undefined;
    const [w, s, e, n] = saved.bbox;
    return [(w + e) / 2, (s + n) / 2];
  }, [initialProject, restoredSnapshot, mode, modelId, imageryUrl, oamItemId]);
  // Snapshot of the current prediction inputs vs what was last submitted,
  const restoredPrediction = getSavedPrediction(initialProject);
  const lastPredictedInputsRef = useRef<string | null>(
    restoredPrediction
      ? JSON.stringify({
          mappingModelId: restoredPrediction.modelId,
          bbox: restoredPrediction.bbox,
          gridZoom: restoredPrediction.gridZoom,
          resolution: restoredPrediction.resolution,
          paramValues: restoredPrediction.params,
          ...runSourcesOf(inputSources),
        })
      : null,
  );

  const predictionInputsSnapshot = useMemo(() => {
    if (!latestBBox || !mappingModelId) return null;
    return JSON.stringify({
      mappingModelId,
      bbox: latestBBox,
      gridZoom: latestGridZoom,
      resolution,
      paramValues,
      ...runSourcesOf(inputSources),
    });
  }, [
    mappingModelId,
    latestBBox,
    latestGridZoom,
    resolution,
    paramValues,
    inputSources,
  ]);

  const isDirty =
    predictionInputsSnapshot === null ||
    predictionInputsSnapshot !== lastPredictedInputsRef.current;

  const {
    openDialog: openModelPickerDialog,
    isOpened: isModelPickerDialogOpened,
    closeDialog: closeModelPickerDialog,
  } = useDialog();
  const { rememberImagery, rememberSource, forgetImagery } =
    useModelInputMemory({
      modelId: modelForMapping?.id ?? null,
      mainImagery: viewImageryKey,
      imageryNames: modelInputs.slice(1).map((input) => input.name),
      geoJSONKeys: geoJSONInputs.map((input) => input.key),
      inputImagery,
      inputSources,
      setInputImagery,
      setInputSource,
    });
  const [droppedArea, setDroppedArea] = useState<
    (AreaFromFile & { tileUrl: string }) | null
  >(null);
  const [stagedImagery, setStagedImagery] = useState<ImagerySelection | null>(
    null,
  );
  const isAdvancedMapping = isAuthenticated && mappingMode === "advanced";
  useSetupTourImagery(
    primaryApplied,
    stagedImagery,
    selectedImagery,
    setStagedImagery,
  );
  const [
    isChoosingImageryFromModelPicker,
    setIsChoosingImageryFromModelPicker,
  ] = useState(false);

  const {
    openDialog: openAdvancedModelPickerDialog,
    isOpened: isAdvancedModelPickerDialogOpened,
    closeDialog: closeAdvancedModelPickerDialog,
  } = useDialog();

  // Site tour trigger logic based on map interactions and prediction state.
  const GRID_ZOOM_IN_DURATION = 1500;

  // Zoom to grid and fit the map to the grid bbox.
  const handleZoomToGrid = useCallback(() => {
    if (map && latestBBox) {
      // This is to prevent the users from interrupting the flyTo animation.
      map.dragPan.disable();
      map.scrollZoom.disable();
      map.boxZoom.disable();
      map.dragRotate.disable();
      map.touchZoomRotate.disable();
      map.touchPitch.disable();
      map.fitBounds(
        [latestBBox[0], latestBBox[1], latestBBox[2], latestBBox[3]],
        {
          padding: mapFitPadding(isSmallViewport),
          duration: GRID_ZOOM_IN_DURATION,
          essential: true,
        },
      );
      map.once("moveend", () => {
        map.dragPan.enable();
        map.scrollZoom.enable();
        map.boxZoom.enable();
        map.dragRotate.enable();
        map.touchZoomRotate.enable();
        map.touchPitch.enable();
      });
      return;
    }
  }, [latestBBox, map, isSmallViewport]);

  // Map Large Area (Export → Map Large Area). Opens when downloadType is set to
  const [isLargeAreaSuccessDialogOpen, setIsLargeAreaSuccessDialogOpen] =
    useState(false);
  const handleLargeAreaSubmit = () => {
    setDownloadType("");
    setIsLargeAreaSuccessDialogOpen(true);
  };
  useEffect(() => {
    if (
      modelForMapping &&
      !hasPolygonOutput(modelForMapping) &&
      outputType === TryFairMapOutputType.POLYGON
    ) {
      setOutputType(TryFairMapOutputType.POINTS);
    }
  }, [modelForMapping, outputType, setOutputType]);

  const {
    predict,
    isPredicting,
    stages: predictStages,
    result: predictResult,
    predictions,
    predictionBBox,
    predictionGridZoom,
    clearPredictions,
    restoreResult,
    cancelPrediction,
  } = useFairPredict(restoredPrediction);

  const handleCancelPrediction = useCallback(() => {
    cancelPrediction();
    lastPredictedInputsRef.current = null;
  }, [cancelPrediction]);

  // Drops the shown result and re-enables Map, for the same or changed inputs.
  const handleClearResults = useCallback(() => {
    lastPredictedInputsRef.current = null;
    clearPredictions();
    setActivePredictionId(null);
    setRestoredSnapshot(null);
  }, [clearPredictions]);

  useClearOnHistoryNavigation(
    useCallback(() => {
      cancelPrediction();
      handleClearResults();
    }, [cancelPrediction, handleClearResults]),
  );

  const applyModelSettings = (model: BaseModelStacItem) => {
    if (model.id !== modelId) pickModel(model.id);
    setResolution(getModelDefaultResolution(model));
    // Keep the feature in step with the chosen model. Otherwise e.g. the
    // Freetown Trees sample leaves feature=buildings, and the advanced picker
    // then "corrects" the model back to the buildings default.
    const category = model.properties["fair:category"];
    if (category && category !== feature) setFeature(category);

    // Reset confidence threshold to model's spec default if available
    const infParams = getInferenceParams(model);
    const confidenceParam = infParams.find(
      (p) => p.key === "confidence_threshold",
    );
    if (confidenceParam && typeof confidenceParam.spec.default === "number") {
      setConfidence(confidenceParam.spec.default);
    }
    setOutputType(getModelOutputType(model));
    // Invalidate so the Map button re-enables for the new model
    handleClearResults();
  };

  const handleSelectModel = (model: BaseModelStacItem) => {
    const keptImagery = imageryKeptOnModelSwitch(
      mode,
      modelPreview?.imagery.url,
    );
    const imageryKey = keptImagery
      ? (keptImagery.oamItemId ?? keptImagery.url)
      : (oamItemId ?? imageryUrl);
    const center: [number, number] | undefined = latestBBox
      ? [
          (latestBBox[0] + latestBBox[2]) / 2,
          (latestBBox[1] + latestBBox[3]) / 2,
        ]
      : imageryCenter;
    setKeptView(
      imageryKey && center && imageryBoundsCenter
        ? { imageryKey, center }
        : null,
    );
    if (keptImagery) {
      setSeletedImagery(null);
      setCurrentModelType(ModelType.IMAGERY);
      setImageryMode(keptImagery);
    } else if (mode !== ModelType.IMAGERY) {
      setCurrentModelType(ModelType.DEMO);
      setMode(ModelType.DEMO);
      setImagery({ url: null, tileServiceType: null, oamItemId: null });
    }
    applyModelSettings(model);
    // Advanced mode compares models on one view, so keep its zoom.
    if (mappingMode === "advanced") {
      setResolution(resolutionKeptOnModelSwitch(resolution, model));
    }
  };

  /**
   * Called when the user picks a model from the Samples tab.
   * Always switches to DEMO mode and clears any active imagery,
   * regardless of the current mode.
   */
  const handleSelectSampleModel = (model: BaseModelStacItem) => {
    setKeptView(null);
    setStagedImagery(null);
    setSeletedImagery(null);
    setCurrentModelType(ModelType.DEMO);
    setMode(ModelType.DEMO);
    setImagery({ url: null, tileServiceType: null, oamItemId: null });
    setSelectedModelId(null);
    applyModelSettings(model);
  };

  const handleResolutionChange = (res: TryFairResolution | number) => {
    setResolution(res);
  };

  const handleParamChange = useCallback(
    (key: string, value: number | string | boolean) => {
      if (key === "confidence_threshold") {
        setConfidence(value as number);
        return;
      }
      setParameterOverride(key, value);
    },
    [setConfidence, setParameterOverride],
  );

  const handleResetAllParameters = useCallback(() => {
    resetParameters();
    resetParameterOverrides();
  }, [resetParameterOverrides, resetParameters]);

  const handleBBoxChange = useCallback(
    (bbox: BBOX, tileZoom: number) => {
      setLatestBBox(bbox);
      setLatestGridZoom(tileZoom);
      setArea([(bbox[0] + bbox[2]) / 2, (bbox[1] + bbox[3]) / 2]);
    },
    [setArea],
  );
  let imageryName = "Custom Imagery";
  let locationName: string | undefined;
  let imageryDetails: string[] = [];
  if (mode === ModelType.DEMO) {
    const row = sampleImageryRow(modelPreview, previewImageryItem);
    imageryName = row.title;
    imageryDetails = row.details;
    locationName = modelPreview?.imagery.name ?? modelPreview?.place?.name;
  } else if (primaryApplied?.source === ImagerySource.OPEN_AERIAL_MAP) {
    imageryName = primaryApplied.item.title;
    locationName = imageryName;
  } else if (customPlace) {
    const row = customImageryRow(customPlace);
    imageryName = row.title;
    imageryDetails = row.details;
    locationName = imageryName;
  }

  const thumbnailZoom = Math.max(1, (latestGridZoom ?? 17) - 1);
  const nothingChosen =
    (mode === ModelType.DEMO && !modelForMapping) || !hasImagery;
  const modelInputSummary: ModelInputSummary = nothingChosen
    ? { title: "Select imagery", subtext: "", thumbnails: [] }
    : {
        title: shortImageryTitle(imageryName),
        subtext: modelInputSubtext({
          imagerySource:
            imageryDetails.length > 0
              ? imageryDetails.join(" · ")
              : primaryApplied?.source === ImagerySource.OPEN_AERIAL_MAP
                ? (IMAGERY_COLLECTIONS[primaryApplied.item.collection] ??
                  "OpenAerialMap")
                : (imagerySourceName(imageryName) ??
                  (mode === ModelType.DEMO
                    ? "Sample imagery"
                    : "Custom imagery")),
          otherImagery: secondaryImageries.map(({ input }) =>
            imageryInputLabel(input, modelInputs.length),
          ),
          geoJSON: geoJSONInputs.map((input) => ({
            names: input,
            source: inputSources[input.key] ?? DEFAULT_GEOJSON_SOURCE,
          })),
        }),
        thumbnails: [
          (primaryApplied?.source === ImagerySource.OPEN_AERIAL_MAP &&
            primaryApplied.item.thumbnailUrl) ||
            tileThumbnailUrl(
              predictionImageUri ?? "",
              latestBBox,
              thumbnailZoom,
            ),
          ...secondaryImageries.map(({ url }) =>
            tileThumbnailUrl(url, latestBBox, thumbnailZoom),
          ),
        ].filter((url): url is string => Boolean(url)),
      };
  useOpenPickerOnLanding(
    initialProject,
    mappingMode,
    openModelPickerDialog,
    isChooseLocationOpen || isPredicting || isModelPickerDialogOpened,
  );
  const openModelInput = (aoi: Feature | null = null) => {
    setModelInputArea(aoi);
    setChooseLocation(true);
  };
  const previewArea = useMemo((): PreviewArea | undefined => {
    if (modelInputArea) return { aoi: modelInputArea };
    if (!latestBBox || latestGridZoom === null) return undefined;
    const { tileX, tileY } = lngLatToTileCoords(
      latestBBox[3],
      latestBBox[0],
      latestGridZoom,
    );
    return {
      grid: { x: Math.round(tileX), y: Math.round(tileY), z: latestGridZoom },
    };
  }, [modelInputArea, latestBBox, latestGridZoom]);

  const currentSnapshot: MappingSnapshot | null = modelForMapping
    ? {
        type: "mapping",
        category:
          mode === ModelType.IMAGERY
            ? feature
            : modelForMapping.properties["fair:category"],
        name: locationName ?? modelForMapping.properties.title,
        model: {
          id: modelForMapping.id,
          title: modelForMapping.properties.title,
        },
        imagery: {
          name: imageryName,
          url: tileserverURL,
        },
        zoom: latestGridZoom,
        bbox: latestBBox,
        url_params: urlState,
        params: paramValues,
      }
    : null;

  const handleMap = useCallback(() => {
    if (
      hasNoModelsForFeature ||
      !modelForMapping ||
      !currentSnapshot ||
      !mappingModelId ||
      !modelUri ||
      !latestBBox ||
      // A shared non-OpenAerialMap image is mapped once its item has loaded.
      !predictionImageUri
    )
      return;

    // Always centerlize the grid whenever the user clicks on Map
    // This is to prevent situations whereby the user drags the grid to another place and the prediction is not visible to them.
    handleZoomToGrid();
    // Save what we just submitted so we can detect duplicate runs
    lastPredictedInputsRef.current = predictionInputsSnapshot;
    const apiParams = Object.fromEntries(
      Object.entries(paramValues).map(([parameterName, parameterValue]) =>
        parameterName === "confidence_threshold"
          ? [parameterName, parseFloat(Number(parameterValue).toFixed(2))]
          : [parameterName, parameterValue],
      ),
    );
    predict(
      {
        model: modelForMapping,
        modelUri,
        imageUri: predictionImageUri,
        inputImagery,
        bbox: latestBBox,
        gridZoom: latestGridZoom ?? undefined,
        resolution,
        params: apiParams,
        inputSources,
      },
      {
        onSuccess: (result) => {
          countPredictionRun(result.modelId).catch((error: unknown) => {
            // The count is a usage figure; a failed report never interrupts the user's run.
            console.warn("Couldn't count the prediction run", error);
          });
          const entry: PredictionHistoryEntry = {
            id: crypto.randomUUID(),
            created_at: new Date().toISOString(),
            snapshot: {
              ...currentSnapshot,
              bbox: result.bbox,
              zoom: result.gridZoom,
              params: result.params,
              url_params: getHistoryUrlParams(
                currentSnapshot.url_params,
                result.params,
                result.gridZoom,
              ),
              prediction_result: result,
            },
          };
          setPredictionHistory((history) =>
            appendPrediction(history, entry, PREDICTION_HISTORY_LIMIT),
          );
          if (
            isAuthenticated &&
            savableHistory([entry], SAVED_PREDICTION_MAX_LENGTH).length === 0
          ) {
            showWarningToast(
              "Too large to save. This result stays on the map until you leave the page.",
              8000,
            );
          }
          setActivePredictionId(entry.id);
          setComparedId(null);
          setHasSuccessfulPrediction(true);
        },
        onError: (error) => {
          if ((error as { code?: string }).code === "ERR_CANCELED") return;
          showErrorToast(error, predictErrorMessage(error));
          lastPredictedInputsRef.current = null;
        },
      },
    );
  }, [
    currentSnapshot,
    modelForMapping,
    mappingModelId,
    modelUri,
    latestBBox,
    paramValues,
    inputSources,
    predict,
    predictionImageUri,
    latestGridZoom,
    resolution,
    predictionInputsSnapshot,
    hasNoModelsForFeature,
    isAuthenticated,
    handleZoomToGrid,
  ]);

  // Map is off when there's no model to map with; the sidebar says why.
  const mapUnavailableReason: MapUnavailableReason | null = linkedModelLoading
    ? null
    : hasNoModelsForFeature
      ? "no-model-for-feature"
      : mode === ModelType.DEMO &&
          !modelsLoading &&
          !localModelLoading &&
          !modelForMapping &&
          models.length === 0
        ? "no-samples"
        : !modelForMapping &&
            modelsReady &&
            !modelsLoading &&
            !localModelLoading
          ? "no-model-chosen"
          : null;

  const isMapButtonDisabled =
    nothingChosen ||
    linkedModelLoading ||
    hasNoModelsForFeature ||
    !isDirty ||
    !latestBBox ||
    !modelForMapping ||
    !mappingModelId ||
    !modelUri;
  const handleOutputTypeChange = (type: TryFairMapOutputType) => {
    setOutputType(type);
    setOutputTypeInStore(type);
    if (isDirty && predictions) {
      handleMap();
    }
  };
  const handleApplyImagery = useCallback(
    (selection: ImagerySelection) => {
      const selectionKey =
        selection.source === ImagerySource.OPEN_AERIAL_MAP
          ? imageryItemKey(selection.item)
          : selection.tileUrl;
      // Applying the image already applied keeps its other inputs and results.
      if (mode === ModelType.IMAGERY && selectionKey === viewImageryKey) {
        setChooseLocation(false);
        return;
      }
      mainImageryRef.current = selectionKey;
      setKeptView(null);
      setSeletedImagery(selection);
      setCurrentModelType(ModelType.IMAGERY);
      // Use the atomic setter so mode + imagery URL land in a single nuqs
      // update. Two separate setParams calls (setMode then setImagery) leave
      // an intermediate render where mode=IMAGERY but imageryUrl is still
      // null, which made use-try-fair-imagery fall back to the sample imagery.
      setImageryMode({
        url:
          selection.source === ImagerySource.CUSTOM ? selection.tileUrl : null,
        tileServiceType:
          selection.source === ImagerySource.CUSTOM
            ? selection.tileServiceType
            : null,
        oamItemId:
          selection.source === ImagerySource.OPEN_AERIAL_MAP
            ? imageryItemKey(selection.item)
            : null,
      });
      // Invalidate the last prediction so the Map button re-enables and stale
      // predictions clear when the imagery changes.
      handleClearResults();
      setChooseLocation(false);
      forgetImagery();

      // Add to recent imageries list.
      const isOam = selection.source === ImagerySource.OPEN_AERIAL_MAP;
      const bounds = selection.bounds ?? null;
      const center = bounds
        ? [(bounds[0] + bounds[2]) / 2, (bounds[1] + bounds[3]) / 2]
        : null;

      const addEntry = (country = "", countryCode = "") => {
        addRecentImagery({
          id: isOam ? imageryItemKey(selection.item) : selection.tileUrl,
          title: isOam ? selection.item.title : "Custom Imagery",
          sourceLabel: isOam
            ? (IMAGERY_COLLECTIONS[selection.item.collection] ?? "Custom")
            : "Custom",
          country,
          countryCode,
          tileUrl: selection.tileUrl,
          bounds,
          selection,
          thumbnailUrl: isOam ? (selection.item.thumbnailUrl ?? null) : null,
          addedAt: new Date().toISOString(),
        });
      };
      if (center) {
        reverseGeocodeCountry(center[0], center[1])
          .then((res) => {
            addEntry(res?.country ?? "", res?.countryCode ?? "");
          })
          .catch(() => {
            addEntry("", "");
          });
      } else {
        addEntry("", "");
      }
    },
    [
      addRecentImagery,
      handleClearResults,
      forgetImagery,
      mode,
      viewImageryKey,
      setCurrentModelType,
      setImageryMode,
      setSeletedImagery,
      setChooseLocation,
    ],
  );

  const handleApplyInputImagery = async (
    name: string,
    selection: ImagerySelection,
  ) => {
    setChooseLocation(false);
    const main = mainImageryRef.current;
    const url = await inputImageryTileUrl(selection);
    if (!url) {
      showErrorToast(undefined, "Couldn't read tiles from this TileJSON.");
      return;
    }
    setInputImagery(name, url);
    rememberImagery(name, selection, main);
    // A prediction made with other input imagery is stale.
    handleClearResults();
  };

  const handleGoToArea = (area: EvaluationArea) => {
    handleApplyImagery({
      source: ImagerySource.CUSTOM,
      tileUrl: area.imageryUrl,
      tileServiceType: getTileServerTypeFromURL(area.imageryUrl),
      bounds: area.bounds,
    });
    const [west, south, east, north] = area.bounds;
    setKeptView({
      imageryKey: area.imageryUrl,
      center: [(west + east) / 2, (south + north) / 2],
    });
  };

  // A dropped area stays on this page only: the URL and Recent keep the tiles.
  const applyMainImagery = (chosen: ImagerySelection) => {
    const { area = null, ...selection } =
      chosen.source === ImagerySource.CUSTOM
        ? chosen
        : { ...chosen, area: null };
    setDroppedArea(area ? { ...area, tileUrl: selection.tileUrl } : null);
    handleApplyImagery(selection);
  };

  /** Re-apply a previously used imagery from the recent list. */
  const handleApplyRecentImagery = useCallback(
    (entry: RecentImageryEntry) => {
      setDroppedArea(null);
      handleApplyImagery(entry.selection);
    },
    [handleApplyImagery],
  );

  const handleRestorePrediction = (entry: PredictionHistoryEntry) => {
    if (isPredicting) return;
    setKeptView(null);
    const snapshot = entry.snapshot;
    const result = snapshot.prediction_result;
    previousMappingModel.current = result.modelId;
    setStagedImagery(null);
    if (
      snapshot.url_params.mode !== mode ||
      snapshot.url_params.imagery !== imageryUrl ||
      snapshot.url_params.oamItem !== oamItemId ||
      snapshot.url_params.imageryType !== imageryTileServiceType
    ) {
      setSeletedImagery(null);
    }
    setCurrentModelType(snapshot.url_params.mode);
    restoreParams(
      getHistoryUrlParams(snapshot.url_params, result.params, result.gridZoom),
    );
    setRestoredSnapshot(snapshot);
    map?.fitBounds(result.bbox, {
      padding: mapFitPadding(isSmallViewport),
      duration: 0,
    });
    setLatestBBox(result.bbox);
    setLatestGridZoom(result.gridZoom);
    restoreResult(result);
    setActivePredictionId(entry.id);
    setComparedId(null);
    lastPredictedInputsRef.current = JSON.stringify({
      mappingModelId: result.modelId,
      bbox: result.bbox,
      gridZoom: result.gridZoom,
      resolution: result.resolution,
      paramValues: result.params,
    });
  };

  // Read once on load; a copy from another page is dropped too.
  useEffect(() => clearHistoryKeptInTab(), []);
  const historyKeptInTabShown = useRef(false);
  useEffect(() => {
    if (!historyKeptInTab || !map || historyKeptInTabShown.current) return;
    historyKeptInTabShown.current = true;
    const active = historyKeptInTab.history.find(
      (entry) => entry.id === historyKeptInTab.activeId,
    );
    if (active) handleRestorePrediction(active);
    if (historyKeptInTab.dropped > 0) {
      showWarningToast("Some older results were too large to keep.", 8000);
    }
  }, [historyKeptInTab, map]);

  // Feedback (Results card, per-feature marking, feedback modals) is for
  // signed-in users; colour-coded classes keep the legend.
  const isFeedbackEnabled = isAuthenticated;
  const canValidateFeatures = outputType === TryFairMapOutputType.POLYGON;
  const canMarkFeatures =
    isAuthenticated && canValidateFeatures && !isPredicting;

  // Saved projects keep only the runs small enough to store, and an active
  // run only if it's one of those.
  const savedHistory = savableHistory(
    predictionHistory,
    SAVED_PREDICTION_MAX_LENGTH,
  );
  const savedActivePredictionId = savedHistory.some(
    (entry) => entry.id === activePredictionId,
  )
    ? activePredictionId
    : null;

  const feedbackContext = useMemo<FeatureFeedbackContext | null>(
    () =>
      isFeedbackEnabled && predictResult && user
        ? {
            stacId: predictResult.modelId,
            bbox: predictResult.bbox,
            userId: user.osm_id,
            config: {
              ...predictResult.params,
              zoom: predictResult.gridZoom,
              resolution: predictResult.resolution,
              image_uri: predictResult.imageUri,
              ...(Object.keys(predictResult.inputImagery ?? {}).length > 1 && {
                input_imagery: predictResult.inputImagery,
              }),
            },
            classProperty: predictionClassStyle?.property ?? undefined,
          }
        : null,
    [isFeedbackEnabled, predictResult, user?.osm_id, predictionClassStyle],
  );

  const feedbackFlow = useFeedbackFlow();
  const featureFeedback = useFeatureFeedback(predictions, feedbackContext);
  const mapWrapperRef = useRef<HTMLDivElement>(null);
  const [sidePanel, setSidePanel] = useState<HTMLDivElement | null>(null);
  const [resultsCard, setResultsCard] = useState<HTMLDivElement | null>(null);
  const resultsBesideLegend = useResultsBesideLegend(
    mapWrapperRef,
    sidePanel,
    resultsCard,
  );
  const { validFeatures, invalidFeatures } = featureFeedback;
  const hasResults = !isPredicting && Boolean(predictions?.features.length);
  const marks = validFeatures.features.length + invalidFeatures.features.length;
  useTourProgress({
    modelId: modelForMapping?.id ?? null,
    isPickerOpen:
      isModelPickerDialogOpened ||
      isAdvancedModelPickerDialogOpened ||
      (isChooseLocationOpen && isChoosingImageryFromModelPicker),
    results: isPredicting ? null : predictions,
    marks,
    isSavingMarks: featureFeedback.isSaving,
  });

  const handleDownloadDetected = useCallback(() => {
    if (!predictions) return;
    geoJSONDowloader(
      getDownloadData(
        predictions,
        outputType,
        predictionBBox,
        predictionGridZoom,
      ),
      `fair-predictions-${outputType.toLowerCase()}`,
    );
  }, [predictions, outputType, predictionBBox, predictionGridZoom]);

  const handleDownloadValid = useCallback(
    () => geoJSONDowloader(validFeatures, "fair-predictions-valid"),
    [validFeatures],
  );
  const handleDownloadInvalid = useCallback(
    () => geoJSONDowloader(invalidFeatures, "fair-predictions-invalid"),
    [invalidFeatures],
  );

  // Shared by the desktop Results card and the mobile Results panel.
  const resultsProps =
    isFeedbackEnabled && predictions
      ? {
          detectedCount: predictions.features.length,
          validCount: validFeatures.features.length,
          invalidCount: invalidFeatures.features.length,
          onProvideFeedback: feedbackFlow.openFeedback,
          onDownloadDetected: handleDownloadDetected,
          // Downloads hold this session's marks, so they need at least one.
          onDownloadValid: validFeatures.features.length
            ? handleDownloadValid
            : undefined,
          onDownloadInvalid: invalidFeatures.features.length
            ? handleDownloadInvalid
            : undefined,
          disabled: isPredicting,
          onClear: isAdvancedMapping ? handleClearResults : undefined,
          classColored: !!predictionClassStyle?.colored,
          pointOutput: outputType === TryFairMapOutputType.POINTS,
        }
      : null;

  // Sync prediction state into the global store so the navbar Export button can access it.
  useEffect(() => {
    setPredictionsInStore(predictions);
    setPredictionBBoxInStore(predictionBBox);
    setPredictionGridZoomInStore(predictionGridZoom);
  }, [predictions, predictionBBox, predictionGridZoom]);

  return (
    <>
      <Head title={TRY_FAIR_PAGE_CONTENT.pageTitle} />
      {isAuthenticated && (
        <MappingProjectAutosave
          key={`${user.osm_id}:${projectId ?? "new"}`}
          enabled={
            hasSuccessfulPrediction &&
            modelsReady &&
            !linkedModelLoading &&
            (mode === ModelType.DEMO ||
              (Boolean(selectedImagery) && tileServiceTypeValidity.valid)) &&
            !isPredicting &&
            !tileLoading
          }
          initialPid={projectId ? Number(projectId) : undefined}
          skipInitialSave={Boolean(initialProject)}
          payload={
            currentSnapshot
              ? {
                  state: {
                    ...currentSnapshot,
                    prediction_result: undefined,
                    prediction_history: savedHistory,
                    active_prediction_id: savedActivePredictionId,
                  },
                }
              : null
          }
        />
      )}

      {/* Feedback dialogs – page level so they're not trapped inside the mobile sheet */}
      <ProvideFeedbackModal
        isOpen={isFeedbackEnabled && feedbackFlow.isFormOpen}
        onClose={feedbackFlow.closeForm}
        onSubmit={feedbackFlow.handleSubmit}
        isSubmitting={feedbackFlow.isSubmitting}
      />
      <FeedbackSentModal
        isOpen={isFeedbackEnabled && feedbackFlow.isSentOpen}
        onClose={feedbackFlow.closeSent}
      />

      {/* Model picker dialog – rendered at page level so it's not trapped inside the mobile sheet */}
      <Dialog
        borderRadius="rounded"
        label="What do you want to map?"
        isOpened={isModelPickerDialogOpened && tourOfferAnswered}
        closeDialog={closeModelPickerDialog}
      >
        <ModelPickerContent
          selectedModel={modelForMapping}
          onSelect={handleSelectSampleModel}
          models={models}
          onClose={closeModelPickerDialog}
          feature={feature}
          onFeatureChange={setFeature}
          stagedImagery={stagedImagery}
          onApplyStagedImagery={(selection) => {
            setStagedImagery(null);
            applyMainImagery(selection);
          }}
          recentImageries={recentImageries}
          onClearRecentImageries={clearRecentImageries}
          hasProgress={Boolean(predictions)}
          onApplyRecentImagery={(entry) => {
            setStagedImagery(null);
            handleApplyRecentImagery(entry);
          }}
          onChooseImagery={() => {
            closeModelPickerDialog();
            setIsChoosingImageryFromModelPicker(true);
            setChooseLocation(true);
          }}
        />
      </Dialog>

      {/* Advanced Model picker dialog */}
      <Dialog
        size={SHOELACE_SIZES.LARGE}
        borderRadius="rounded"
        label="Which model do you want to use?"
        isOpened={isAdvancedModelPickerDialogOpened}
        preventClose
        closeDialog={closeAdvancedModelPickerDialog}
      >
        {mappingMode === "advanced" && isAdvancedModelPickerDialogOpened && (
          <AdvancedModelPickerContent
            feature={feature}
            onSelect={handleSelectModel}
            onFeatureChange={setFeature}
            onClose={closeAdvancedModelPickerDialog}
            onGoToArea={handleGoToArea}
            onViewSample={handleSelectSampleModel}
          />
        )}
      </Dialog>

      {/* Map Large Area (Export → Map Large Area) */}
      <MapLargeAreaModal
        isOpened={downloadType === "large-area"}
        closeDialog={() => setDownloadType("")}
        tileServerURL={tileserverURL}
        imageryBounds={imageryBounds}
        imageryFootprint={imageryFootprint?.geometry ?? null}
        onSubmit={handleLargeAreaSubmit}
        modelInput={
          mappingMode === "advanced" || geoJSONInputs.length > 0
            ? modelInputSummary
            : undefined
        }
        onChangeModelInput={openModelInput}
        viewBounds={latestBBox}
        initialArea={
          selectedImagery?.source === ImagerySource.CUSTOM &&
          droppedArea?.tileUrl === selectedImagery.tileUrl
            ? droppedArea
            : null
        }
      />

      {/* Imagery/location dialog – rendered at page level */}
      <ImageryLocationDialog
        isOpened={isChooseLocationOpen}
        isCustomImageryEnabled={mappingMode === "advanced"}
        isEventFilterEnabled={mappingMode === "advanced"}
        label={
          mappingMode === "advanced" && !isChoosingImageryFromModelPicker
            ? "Model input"
            : undefined
        }
        area={
          modelInputArea ? getGeoJSONFeatureBounds(modelInputArea) : latestBBox
        }
        previewArea={previewArea}
        appliedImagery={
          isChoosingImageryFromModelPicker ? stagedImagery : primaryApplied
        }
        previewImageryUrl={tileserverURL}
        closeDialog={() => {
          setChooseLocation(false);
          setIsChoosingImageryFromModelPicker(false);
          setModelInputArea(null);
        }}
        onBackToModelPicker={
          isChoosingImageryFromModelPicker
            ? () => {
                setChooseLocation(false);
                setIsChoosingImageryFromModelPicker(false);
                openModelPickerDialog();
              }
            : undefined
        }
        inputTabs={
          !isChoosingImageryFromModelPicker &&
          modelInputs.length + geoJSONInputs.length > 1
            ? [
                ...modelInputs.map((input, index) => ({
                  name: input.name,
                  label: imageryInputLabel(input, modelInputs.length),
                  optional: Boolean(input["fair:optional"]),
                  imagery:
                    index === 0
                      ? primaryApplied
                      : (appliedSelections[input.name] ?? null),
                })),
                ...geoJSONInputs.map((input) => ({
                  name: input.key,
                  label: input.label,
                  optional: false,
                  geoJSON: {
                    input,
                    value: inputSources[input.key] ?? DEFAULT_GEOJSON_SOURCE,
                  },
                })),
              ]
            : undefined
        }
        onApplyGeoJSON={(key, source) => {
          setInputSource(key, source);
          rememberSource(key, source);
        }}
        onApply={(chosen, inputName) => {
          if (isChoosingImageryFromModelPicker) {
            setStagedImagery(chosen);
            return;
          }
          if (inputName && inputName !== modelInputs[0]?.name) {
            // A dropped area only applies to the main imagery.
            const { area: _area, ...selection } =
              chosen.source === ImagerySource.CUSTOM
                ? chosen
                : { ...chosen, area: null };
            handleApplyInputImagery(inputName, selection).catch(
              (error: unknown) =>
                showErrorToast(
                  error,
                  "Couldn't read tiles from this TileJSON.",
                ),
            );
            return;
          }
          applyMainImagery(chosen);
        }}
      />
      <SignInPromptDialog
        isOpened={showSigninModal}
        closeDialog={() => setShowSigninModal(false)}
      />

      <MapLargeAreaRequestSuccess
        isOpen={isLargeAreaSuccessDialogOpen}
        onClose={() => setIsLargeAreaSuccessDialogOpen(false)}
      />

      <div className="flex min-h-0 flex-1 flex-col fullscreen">
        <div
          className="flex-grow relative"
          style={isSmallViewport ? MAP_ABOVE_SHEET_STYLE : undefined}
        >
          <PredictionHistoryPanel
            open={showPredictionHistory}
            entries={predictionHistory}
            activeId={activePredictionId}
            disabled={isPredicting}
            comparedId={comparedEntry?.id ?? null}
            onSelect={handleRestorePrediction}
            onCompare={(entry) => {
              setComparedId(entry?.id ?? null);
              setShowPredictionHistory(false);
            }}
            onClose={() => setShowPredictionHistory(false)}
          />
          <div ref={mapWrapperRef} className="absolute inset-0">
            <TryFairMap
              map={map}
              mapContainerRef={mapContainerRef}
              outputType={outputType}
              tileServerURL={tileserverURL}
              tileLoading={tileLoading}
              tileServiceValid={tileServiceTypeValidity.valid}
              onBBoxChange={handleBBoxChange}
              predictions={predictions}
              predictionBBox={predictionBBox}
              predictionGridZoom={predictionGridZoom}
              hasNoResults={
                !isPredicting &&
                Boolean(predictions && !predictions.features.length)
              }
              imageryCenter={keptCenter ?? restoredCenter ?? imageryCenter}
              resolution={resolution}
              isPredicting={isPredicting}
              preImageryUrl={preImageryUrl}
              preImageryLabels={preImageryLabels}
              comparison={
                comparedEntry && activeEntry
                  ? {
                      id: `${comparedEntry.id}|${activeEntry.id}`,
                      result: comparedEntry.snapshot.prediction_result,
                      labels: [
                        comparedEntry.snapshot.model.title,
                        activeEntry.snapshot.model.title,
                      ],
                      classStyle: comparedClassStyle,
                    }
                  : null
              }
              predictionClassStyle={predictionClassStyle}
              isFeedbackOpen={featureFeedback.selectedIds.length > 0}
              feedback={featureFeedback}
              canMarkFeatures={canMarkFeatures}
              canFitToBounds={true}
              showLegend={!isFeedbackEnabled || !!predictionClassStyle?.colored}
              onHelp={() =>
                startTour(isAdvancedMapping ? "advanced" : "samples")
              }
              hasImagery={!nothingChosen}
              notice={
                nothingChosen && modelsReady && !linkedModelLoading
                  ? TRY_FAIR_PAGE_CONTENT.map.startNotice
                  : undefined
              }
              belowLegend={
                resultsProps &&
                resultsBesideLegend && (
                  <div
                    ref={setResultsCard}
                    className="max-w-[300px] shrink-0 shadow-lg rounded-lg"
                  >
                    <ResultsSummary
                      {...resultsProps}
                      className="bg-white rounded-lg p-3"
                    />
                  </div>
                )
              }
            />
            <FeatureFeedbackLayer
              map={map}
              containerRef={mapWrapperRef}
              predictions={predictions}
              feedback={featureFeedback}
              enabled={canMarkFeatures}
              multiSelect={isAdvancedMapping}
              classStyle={predictionClassStyle}
            />
          </div>

          {!isSmallViewport && (
            <div
              ref={setSidePanel}
              className="absolute top-4 left-4 z-10 flex flex-col gap-3 w-[300px] max-h-[calc(100%-2rem)] overflow-y-auto"
            >
              <TryFairSidebar
                className="w-full"
                selectedModel={modelForMapping}
                models={models}
                modelsLoading={
                  modelsLoading || localModelLoading || linkedModelLoading
                }
                onSelectModel={handleSelectModel}
                outputType={outputType}
                onOutputTypeChange={handleOutputTypeChange}
                resolution={resolution}
                onResolutionChange={handleResolutionChange}
                groundLatitude={groundLatitude}
                inferenceParams={inferenceParams}
                paramValues={paramValues}
                onParamChange={handleParamChange}
                onApplyAdvancedSettings={applySettings}
                onResetParameters={handleResetAllParameters}
                isParametersDefault={isParametersDefault}
                onMap={handleMap}
                onCancelPrediction={handleCancelPrediction}
                isPredicting={isPredicting}
                predictStages={predictStages}
                isMapButtonDisabled={isMapButtonDisabled}
                isMapped={!isDirty && mapUnavailableReason === null}
                mapUnavailableReason={mapUnavailableReason}
                featureLabel={cleanFeatureLabel(feature)}
                openMobileModelPickerDialog={openModelPickerDialog}
                openAdvancedModelPickerDialog={openAdvancedModelPickerDialog}
                modelInput={modelInputSummary}
                onChangeModelInput={() => openModelInput()}
              />
              {resultsProps && !resultsBesideLegend && (
                <div ref={setResultsCard} className="shadow-lg rounded-lg">
                  <ResultsSummary
                    {...resultsProps}
                    className="bg-white rounded-lg p-3"
                  />
                </div>
              )}
            </div>
          )}

          <StartMappingTour
            ready={modelsReady}
            isAdvanced={isAdvancedMapping}
            isAuthenticated={isAuthenticated}
            isSmallViewport={isSmallViewport}
            canMark={canMarkFeatures}
            canValidate={canValidateFeatures}
            map={map}
            predictions={predictions}
            modelSelected={Boolean(modelForMapping)}
            hasImagery={Boolean(primaryApplied)}
            setupImageryChosen={Boolean(stagedImagery ?? selectedImagery)}
            setupApplied={isSetupApplied(selectedImagery, stagedImagery)}
            hasResults={hasResults}
            hasMarks={!featureFeedback.isSaving && marks > 0}
            isPredicting={isPredicting}
          />

          {isSmallViewport && <MobileMapToolbar />}

          {isSmallViewport && resultsProps && (
            // Floats above the map credits over the collapsed settings sheet
            // (20% of the screen); the expanded sheet slides over it.
            <div className="fixed inset-x-3 bottom-[calc(20dvh+44px)] z-[5]">
              <MobileResultsPanel
                {...resultsProps}
                // Selecting a feature collapses Results so the 👍/👎 popup
                // stays visible.
                forceCollapsed={featureFeedback.selectedIds.length > 0}
              />
            </div>
          )}

          {isSmallViewport && (
            <div className="relative">
              <MapBottomSheet
                label="Map settings"
                expand={isTourOnSidebarImagery}
              >
                <div className="flex flex-col gap-3">
                  <TryFairSidebar
                    selectedModel={modelForMapping}
                    models={models}
                    modelsLoading={
                      modelsLoading || localModelLoading || linkedModelLoading
                    }
                    onSelectModel={handleSelectModel}
                    outputType={outputType}
                    onOutputTypeChange={handleOutputTypeChange}
                    resolution={resolution}
                    onResolutionChange={handleResolutionChange}
                    groundLatitude={groundLatitude}
                    inferenceParams={inferenceParams}
                    paramValues={paramValues}
                    onParamChange={handleParamChange}
                    onApplyAdvancedSettings={applySettings}
                    onResetParameters={handleResetAllParameters}
                    isParametersDefault={isParametersDefault}
                    onMap={handleMap}
                    onCancelPrediction={handleCancelPrediction}
                    isPredicting={isPredicting}
                    predictStages={predictStages}
                    isMapButtonDisabled={isMapButtonDisabled}
                    isMapped={!isDirty && mapUnavailableReason === null}
                    mapUnavailableReason={mapUnavailableReason}
                    featureLabel={cleanFeatureLabel(feature)}
                    className="w-full shadow-none"
                    openMobileModelPickerDialog={openModelPickerDialog}
                    openAdvancedModelPickerDialog={
                      openAdvancedModelPickerDialog
                    }
                    modelInput={modelInputSummary}
                    onChangeModelInput={() => openModelInput()}
                  />
                </div>
              </MapBottomSheet>
            </div>
          )}
        </div>
      </div>
    </>
  );
};

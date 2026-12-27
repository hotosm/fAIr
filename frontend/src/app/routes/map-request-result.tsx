import { Head } from "@/components/seo";
import { useAuth } from "@/app/providers/auth-provider";
import {
  MobileResultsPanel,
  ResultsSummary,
  useFeatureFeedback,
  type FeatureFeedbackContext,
  type FeatureFeedbackState,
} from "@/features/feedback";
import { geoJSONDowloader } from "@/utils/geo/geo-utils";
import { ChevronDownIcon, ClipboardIcon } from "@/components/ui/icons";
import { APPLICATION_ROUTES } from "@/constants/routes";
import { TryFairMapOutputType } from "@/enums";
import {
  getImageryTileJSONUrl,
  imageryItemKey,
} from "@/features/try-fair/api/hot-imagery";
import { useTryFairParams } from "@/features/try-fair/hooks/use-try-fair-params";
import { useOAMItem } from "@/features/try-fair/hooks/use-oam-item";
import {
  featureDisplayName,
  outputTypesFor,
} from "@/features/try-fair/utils/common";
import {
  imageryInputLabel,
  lowerFirst,
} from "@/features/try-fair/utils/model-input-names";
import { useStacModelItem } from "@/features/try-fair/hooks/use-base-models";
import { largeResultTilesUrl } from "@/features/user-profile/components/map-requests/result-tiles";
import { MapRequestMapMenu } from "@/features/user-profile/components/map-requests/map-request-nav-links";
import {
  MapRequestResultMap,
  resultFitBox,
  useResultFeatures,
  useShownResultFeatures,
} from "@/features/user-profile/components/map-requests/map-request-result-map";
import {
  applyResultFilter,
  NO_RESULT_FILTER,
  resultFilterOptions,
  type ResultFilter,
} from "@/features/user-profile/components/map-requests/result-filters";
import { ResultFiltersPanel } from "@/features/user-profile/components/map-requests/result-filters-panel";
import {
  getPredictionClassStyle,
  type PredictionClassStyle,
} from "@/features/try-fair/utils/prediction-classes";
import {
  useGetAPIBaseModelById,
  useGetAPILocalModelById,
} from "@/features/try-fair/api/features-to-map";
import { ModelDetailsDialog } from "@/features/try-fair/components/model-picker/model-details-dialog";
import { useGetSinglePrediction } from "@/features/user-profile/hooks/use-predictions";
import {
  getModelUsed,
  getPredictionName,
} from "@/features/user-profile/components/overview/map-request-fields";
import { Spinner } from "@/components/ui/spinner";
import {
  MAP_ABOVE_SHEET_STYLE,
  MapBottomSheet,
} from "@/components/ui/drawer/map-bottom-sheet";
import useScreenSize from "@/hooks/use-screen-size";
import { BBOX, TOfflinePrediction } from "@/types";
import {
  cn,
  downloadFileAs,
  getGeoJSONFeatureBounds,
  showErrorToast,
  showSuccessToast,
} from "@/utils";
import { useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { Link, useLocation, useParams } from "react-router-dom";
import { ParametersIcon } from "@/components/ui/icons/parameters-icon";
import { MapPlayIcon } from "@/components/ui/icons/map-play-icon";
import { mapAgainLink } from "@/features/user-profile/components/map-requests/map-again";
import { ToolTip } from "@/components/ui/tooltip";

const MapRequestResults = ({
  total,
  feedback,
  classStyle,
  outputType,
  geojsonUrl,
  predictionId,
  floating = false,
}: {
  total?: number | null;
  feedback: FeatureFeedbackState | null;
  classStyle: PredictionClassStyle | null;
  outputType: TryFairMapOutputType;
  geojsonUrl?: string;
  predictionId: number;
  floating?: boolean;
}) => {
  if (total == null) return null;
  const summaryProps = {
    detectedCount: total,
    validCount: feedback?.validFeatures.features.length,
    invalidCount: feedback?.invalidFeatures.features.length,
    classColored: !!classStyle?.colored,
    pointOutput: outputType === TryFairMapOutputType.POINTS,
    onProvideFeedback: () => {},
    onDownloadDetected: geojsonUrl
      ? () =>
          // A presigned S3 URL served inline, so saved as a file.
          downloadFileAs(geojsonUrl, `prediction-${predictionId}.geojson`)
      : undefined,
    onDownloadValid: feedback?.validFeatures.features.length
      ? () =>
          geoJSONDowloader(
            feedback.validFeatures,
            `prediction-${predictionId}-valid`,
          )
      : undefined,
    onDownloadInvalid: feedback?.invalidFeatures.features.length
      ? () =>
          geoJSONDowloader(
            feedback.invalidFeatures,
            `prediction-${predictionId}-invalid`,
          )
      : undefined,
  };
  return floating ? (
    <MobileResultsPanel
      {...summaryProps}
      forceCollapsed={(feedback?.selectedIds.length ?? 0) > 0}
    />
  ) : (
    <ResultsSummary {...summaryProps} />
  );
};

/** Info card shown over the map, styled like the Try fAIr sidebar. */
export const ResultInfoCard = ({
  imageryName,
  imageryLink,
  inputImagery,
  featureMapped,
  modelName,
  modelStacId,
  outputType,
  onOutputTypeChange,
  zoom,
  params,
  showDownloadResult,
  geojsonUrl,
  tilesUrl,
  featureCount,
  predictionId,
  feedback,
  filter,
  onFilterChange,
  floatingResults = false,
  mapAgainHref,
  className,
}: {
  imageryName: string;
  imageryLink: string;
  /** Imagery per model input; with more than one, each gets its own row and link. */
  inputImagery?: TOfflinePrediction["imagery"];
  featureMapped: string;
  modelName: string;
  modelStacId: string;
  outputType: TryFairMapOutputType;
  onOutputTypeChange: (type: TryFairMapOutputType) => void;
  zoom: TOfflinePrediction["zoom"];
  params: TOfflinePrediction["params"];
  showDownloadResult: boolean;
  geojsonUrl?: string;
  /** Set for a large result, drawn from tiles: counts come from `featureCount`. */
  tilesUrl?: string;
  featureCount?: number | null;
  predictionId: number;
  /** Marks on this map request; null while marking is off. */
  feedback: FeatureFeedbackState | null;
  filter: ResultFilter;
  onFilterChange: (filter: ResultFilter) => void;
  /** Leaves Results out, for phones, where they float over the map. */
  floatingResults?: boolean;
  mapAgainHref: string;
  className?: string;
}) => {
  const { mappingMode } = useTryFairParams();
  const { data: modelItem } = useStacModelItem(modelStacId);
  const { data: predictions } = useResultFeatures(
    tilesUrl ? undefined : geojsonUrl,
  );
  const total = tilesUrl ? featureCount : predictions?.features.length;
  const classStyle = useMemo(
    () => getPredictionClassStyle(modelItem),
    [modelItem],
  );
  const filterOptions = useMemo(
    () => resultFilterOptions(classStyle),
    [classStyle],
  );
  const shownCount = useMemo(
    () =>
      predictions ? applyResultFilter(predictions, filter).features.length : 0,
    [predictions, filter],
  );
  const { isAuthenticated } = useAuth();
  // Advanced mode needs a signed-in user, as on Start Mapping.
  const isAdvanced = isAuthenticated && mappingMode === "advanced";
  const modelInputLabel = isAdvanced ? "Model input" : "Imagery";
  // The prediction records one STAC id, for a base or a local model.
  const baseLookup = useGetAPIBaseModelById(modelStacId, isAdvanced);
  const localLookup = useGetAPILocalModelById(modelStacId, isAdvanced);
  const baseModel = baseLookup.data?.results[0];
  const detailsModel = baseModel ?? localLookup.data?.results[0] ?? null;
  const [showDetails, setShowDetails] = useState(false);
  // Tiles hold the shapes as drawn, so a large result has no points output.
  const outputTypes = outputTypesFor(modelItem).filter(({ type }) =>
    tilesUrl
      ? type === TryFairMapOutputType.POLYGON
      : type !== TryFairMapOutputType.CLUSTER,
  );

  const copyLink = async (link: string, message: string) => {
    try {
      await navigator.clipboard.writeText(link);
      showSuccessToast(message);
    } catch (error) {
      showErrorToast(error, "Couldn't copy the link. Please try again.");
    }
  };
  const modelInputs = modelItem?.properties["mlm:input"] ?? [];
  const inputRows =
    inputImagery && Object.keys(inputImagery).length > 1
      ? Object.entries(inputImagery).map(([name, link], _, all) => ({
          name: imageryInputLabel(
            modelInputs.find((input) => input.name === name) ?? { name },
            all.length,
          ),
          link,
        }))
      : [{ name: imageryName, link: imageryLink }];

  return (
    <div
      className={cn(
        "relative w-[300px] rounded-lg bg-white p-2 shadow-lg sm:px-3 sm:py-4 space-y-3 overflow-visible",
        className,
      )}
    >
      <div>
        <p className="text-dark text-xs mb-2">Feature Mapped</p>
        <div className="flex items-center gap-2 rounded-lg border border-gray-border bg-gray-white px-3 py-2.5 text-xs text-dark">
          {featureMapped}
        </div>
      </div>

      <div>
        <p className="text-dark text-xs mb-2">Model</p>
        {isAdvanced && detailsModel ? (
          <button
            type="button"
            onClick={() => setShowDetails(true)}
            className="w-full break-words rounded-lg border border-gray-border bg-gray-white px-3 py-2.5 text-left text-xs text-dark"
          >
            {modelName}
          </button>
        ) : (
          <div className="break-words rounded-lg border border-gray-border bg-gray-white px-3 py-2.5 text-xs text-dark">
            {modelName}
          </div>
        )}
      </div>
      {isAdvanced &&
        // Portalled so the page header doesn't stack above the dialog.
        createPortal(
          <ModelDetailsDialog
            model={showDetails ? detailsModel : null}
            source={baseModel ? "base" : "local"}
            isSelected={false}
            onClose={() => setShowDetails(false)}
          />,
          document.body,
        )}

      <div>
        <p className="text-dark text-xs mb-2">{modelInputLabel}</p>
        <div className="divide-y divide-gray-border overflow-hidden rounded-lg border border-[#687075] bg-gray-white">
          {inputRows.map(({ name, link }) => (
            <div key={name} className="flex items-stretch">
              <div className="flex flex-1 min-w-0 items-center gap-2 pl-2.5 pr-2 py-2">
                <p
                  className="flex-1 min-w-0 truncate text-xs font-semibold leading-tight text-dark"
                  title={name}
                >
                  {name}
                </p>
              </div>

              <div className="my-2 w-px shrink-0 bg-gray-border" />

              <div className="flex items-center p-2">
                <button
                  type="button"
                  onClick={() =>
                    copyLink(link, "Copied imagery link to clipboard.")
                  }
                  disabled={!link}
                  aria-label={
                    inputRows.length > 1
                      ? `Copy link to ${lowerFirst(name)}`
                      : "Copy link to imagery"
                  }
                  title="Copy the imagery link (TMS) to use it in other tools"
                  className="flex items-center gap-1.5 rounded-lg bg-[#F0EFEF] px-3 py-2 text-xs text-dark disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <ClipboardIcon className="size-4" aria-hidden="true" />
                  Copy link
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>

      {outputTypes.length > 1 && (
        <div>
          <p className="text-dark text-xs mb-2">Map Output</p>
          <div className="flex items-center gap-2">
            {outputTypes.map(({ type, label, icon }) => (
              <ToolTip key={type} content={label}>
                <button
                  type="button"
                  aria-label={label}
                  onClick={() => onOutputTypeChange(type)}
                  className={cn(
                    "flex-1 flex items-center justify-center py-2 rounded-lg",
                    outputType === type
                      ? "bg-secondary text-primary border-[#D63F4080] border"
                      : "bg-off-white",
                  )}
                >
                  {icon}
                </button>
              </ToolTip>
            ))}
          </div>
        </div>
      )}

      {isAdvanced && total != null && (
        <ResultFiltersPanel
          options={filterOptions}
          filter={filter}
          onChange={onFilterChange}
          shown={tilesUrl ? undefined : shownCount}
          total={total}
        />
      )}

      {isAdvanced && (
        <details aria-label="Prediction configuration" className="group">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-xs font-semibold text-dark [&::-webkit-details-marker]:hidden">
            <span className="flex gap-2 items-center">
              <ParametersIcon />
              Prediction configuration
            </span>
            <ChevronDownIcon
              className="size-3 shrink-0 transition-transform group-open:rotate-180"
              aria-hidden="true"
            />
          </summary>
          <dl className="mt-3 space-y-3 text-xs">
            <div className="flex items-start justify-between gap-3">
              <dt className="text-grey">Zoom level</dt>
              <dd className="text-dark font-medium tabular-nums">{zoom}</dd>
            </div>
            {Object.entries(params ?? {}).map(([key, value]) => (
              <div key={key} className="flex items-start justify-between gap-3">
                <dt
                  className="min-w-0 break-words capitalize text-grey"
                  title={key}
                >
                  {key.replace(/_/g, " ")}
                </dt>
                <dd className="max-w-[45%] break-words text-right font-medium tabular-nums text-dark">
                  {typeof value === "string" && /^https?:\/\//.test(value) ? (
                    <button
                      type="button"
                      onClick={() =>
                        copyLink(value, "Copied link to clipboard.")
                      }
                      title={value}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#F0EFEF] px-2 py-1 text-xs font-normal text-dark"
                    >
                      <ClipboardIcon className="size-3.5" aria-hidden="true" />
                      Copy link
                    </button>
                  ) : (
                    value
                  )}
                </dd>
              </div>
            ))}
          </dl>
          {Object.keys(params ?? {}).length === 0 && (
            <p className="mt-3 text-xs text-grey">No parameters recorded.</p>
          )}
        </details>
      )}

      {isAdvanced && (
        <Link
          to={mapAgainHref}
          className="flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-primary px-4 text-sm font-medium text-white"
        >
          <MapPlayIcon className="size-4" aria-hidden="true" />
          Map again
        </Link>
      )}

      {showDownloadResult && !floatingResults && (
        <MapRequestResults
          total={total}
          feedback={feedback}
          classStyle={classStyle}
          outputType={outputType}
          geojsonUrl={geojsonUrl}
          predictionId={predictionId}
        />
      )}
    </div>
  );
};

export const MapRequestResultPage = () => {
  const { isAuthenticated, user } = useAuth();
  const { id } = useParams();
  const location = useLocation();
  // The row the user clicked seeds the query so it renders instantly; a direct
  // URL / refresh falls back to fetching the prediction by id.
  const initialPrediction = (
    location.state as { prediction?: TOfflinePrediction }
  )?.prediction;
  const {
    data: prediction,
    isPending,
    isError,
  } = useGetSinglePrediction(id, initialPrediction);

  const { isSmallViewport } = useScreenSize();
  const { mappingMode } = useTryFairParams();

  const [outputType, setOutputType] = useState<TryFairMapOutputType>(
    TryFairMapOutputType.POLYGON,
  );
  const [chosenFilter, setFilter] = useState<ResultFilter>(NO_RESULT_FILTER);
  const isAdvanced = isAuthenticated && mappingMode === "advanced";
  const filter = isAdvanced ? chosenFilter : NO_RESULT_FILTER;

  const geojsonUrl = prediction?.assets?.geojson;
  const tilesUrl = largeResultTilesUrl(prediction);
  const featuresUrl = tilesUrl ? undefined : geojsonUrl;
  const { data: predictions = null } = useResultFeatures(featuresUrl);
  const shownPredictions = useShownResultFeatures(featuresUrl, filter);
  // Marks are matched to the features drawn, as in try-now.
  const { data: modelItem } = useStacModelItem(prediction?.local_model_stac_id);
  const classStyle = useMemo(
    () => getPredictionClassStyle(modelItem),
    [modelItem],
  );
  const isFeedbackEnabled = isAuthenticated && modelItem !== undefined;
  const resultBox = useMemo(
    () => resultFitBox(predictions, prediction?.bbox ?? null),
    [predictions, prediction?.bbox],
  );
  const feedbackContext = useMemo<FeatureFeedbackContext | null>(
    () =>
      isFeedbackEnabled && prediction && predictions && resultBox && user
        ? {
            stacId: prediction.local_model_stac_id,
            bbox: resultBox,
            userId: user.osm_id,
            predictionId: prediction.id,
            config: { zoom: prediction.zoom },
            classProperty: classStyle?.property ?? undefined,
          }
        : null,
    [
      isFeedbackEnabled,
      prediction,
      predictions,
      resultBox,
      user?.osm_id,
      classStyle,
    ],
  );
  const featureFeedback = useFeatureFeedback(shownPredictions, feedbackContext);
  // Stable, so selecting or marking a feature doesn't refit the map.
  const bounds = useMemo<BBOX | null>(
    () =>
      prediction?.bbox ??
      (prediction?.geometry
        ? getGeoJSONFeatureBounds({
            type: "Feature",
            geometry: prediction.geometry,
            properties: {},
          })
        : null),
    [prediction?.bbox, prediction?.geometry],
  );

  // Fetch the OpenAerialMap item title for the sidebar name. The item id is
  // embedded in the imagery URL (…/items/{id}/tiles/…). Runs unconditionally.
  const imageryItem = prediction?.image_uri?.match(
    /\/collections\/([^/?]+)\/items\/([^/?]+)/,
  );
  const oamItemId = imageryItem
    ? imageryItemKey({ collection: imageryItem[1], id: imageryItem[2] })
    : null;
  const { item: oamItem } = useOAMItem(oamItemId);
  const imageryName =
    oamItem?.title ||
    (prediction?.image_uri?.startsWith("https://tiles.openaerialmap.org/")
      ? "OpenAerialMap imagery"
      : "Custom imagery");
  const featureMapped = prediction?.category
    ? featureDisplayName(prediction.category)
    : "-";

  if (isPending) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center">
        <Head title="Map Request Result" />
        <Spinner style={{ fontSize: "2rem" }} />
      </div>
    );
  }

  if (isError || !prediction) {
    return (
      <div className="app-padding flex min-h-[60vh] flex-col items-center justify-center gap-y-4 text-center">
        <Head title="Map Request Result" />
        <p className="text-grey text-body-2">
          Couldn't load this map request result.
        </p>
        <Link
          to={APPLICATION_ROUTES.PROFILE_OFFLINE_PREDICTIONS}
          className="text-primary"
        >
          Go to Map Requests
        </Link>
      </div>
    );
  }

  const name = getPredictionName(prediction);
  const imageryUrl = imageryItem
    ? getImageryTileJSONUrl(
        imageryItem[2],
        new URL(prediction.image_uri ?? "").searchParams.get("assets") ??
          "visual",
        imageryItem[1],
      )
    : (prediction.image_uri ?? "").replace("@1x", "");
  const mapAgainHref = mapAgainLink(prediction, bounds, outputType);

  return (
    <>
      <Head title={`${name} — Result`} />
      {/* Same shell as the Try fAIr page. */}
      <div className="flex min-h-0 flex-1 flex-col fullscreen">
        <div
          className="flex-grow relative"
          style={isSmallViewport ? MAP_ABOVE_SHEET_STYLE : undefined}
        >
          {geojsonUrl ? (
            <MapRequestResultMap
              imageryUrl={imageryUrl}
              geojsonUrl={geojsonUrl}
              outputType={outputType}
              bounds={bounds}
              gridZoom={prediction.zoom}
              modelStacId={prediction.local_model_stac_id}
              inputImagery={prediction.imagery}
              shownPredictions={shownPredictions}
              feedback={featureFeedback}
              canMark={
                isFeedbackEnabled &&
                !tilesUrl &&
                outputType === TryFairMapOutputType.POLYGON
              }
              multiSelect={mappingMode === "advanced"}
              tilesUrl={tilesUrl}
              filter={filter}
              showLayers={isAdvanced}
              imageryName={imageryName}
              belowLegend={
                isSmallViewport &&
                isAuthenticated && (
                  <MapRequestResults
                    total={
                      tilesUrl
                        ? prediction.feature_count
                        : predictions?.features.length
                    }
                    feedback={feedbackContext ? featureFeedback : null}
                    classStyle={classStyle}
                    outputType={outputType}
                    geojsonUrl={geojsonUrl}
                    predictionId={prediction.id}
                    floating
                  />
                )
              }
            />
          ) : (
            <div className="flex h-full items-center justify-center bg-off-white">
              <p className="text-grey">No result available yet.</p>
            </div>
          )}

          {isSmallViewport && <MapRequestMapMenu prediction={prediction} />}

          {!isSmallViewport && (
            <ResultInfoCard
              imageryName={imageryName}
              imageryLink={prediction.image_uri ?? ""}
              inputImagery={prediction.imagery}
              featureMapped={featureMapped}
              modelName={getModelUsed(prediction)}
              modelStacId={prediction.local_model_stac_id}
              outputType={outputType}
              onOutputTypeChange={setOutputType}
              zoom={prediction.zoom}
              params={prediction.params}
              showDownloadResult={isAuthenticated}
              geojsonUrl={geojsonUrl}
              tilesUrl={tilesUrl}
              featureCount={prediction.feature_count}
              predictionId={prediction.id}
              feedback={feedbackContext ? featureFeedback : null}
              filter={filter}
              onFilterChange={setFilter}
              mapAgainHref={mapAgainHref}
              className="absolute top-4 left-4 z-10 max-h-[calc(100%-2rem)] overflow-y-auto"
            />
          )}

          {isSmallViewport && (
            // Above the legend and Results stack, which floats over the map's swipe handle.
            <div className="relative z-20">
              <MapBottomSheet label="Map request details">
                <ResultInfoCard
                  imageryName={imageryName}
                  imageryLink={prediction.image_uri ?? ""}
                  inputImagery={prediction.imagery}
                  featureMapped={featureMapped}
                  modelName={getModelUsed(prediction)}
                  modelStacId={prediction.local_model_stac_id}
                  outputType={outputType}
                  onOutputTypeChange={setOutputType}
                  zoom={prediction.zoom}
                  params={prediction.params}
                  showDownloadResult={isAuthenticated}
                  geojsonUrl={geojsonUrl}
                  tilesUrl={tilesUrl}
                  featureCount={prediction.feature_count}
                  predictionId={prediction.id}
                  feedback={feedbackContext ? featureFeedback : null}
                  filter={filter}
                  onFilterChange={setFilter}
                  floatingResults
                  mapAgainHref={mapAgainHref}
                  className="w-full shadow-none"
                />
              </MapBottomSheet>
            </div>
          )}
        </div>
      </div>
    </>
  );
};

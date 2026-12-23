import { MapComponent } from "@/components/map";
import { Map } from "maplibre-gl";
import { RefObject, useCallback, useEffect, useRef, useState } from "react";
import { TryFairMapOutputType, TryFairResolution } from "@/enums/try-fair";
import { BBOX } from "@/types";
import { TryFairDraggableGrid } from "@/features/try-fair/components/map/draggable-grid";
import { TryFairPredictionsLayer } from "@/features/try-fair/components/map/try-fair-prediction-results";
import {
  SWIPE_LABEL_INSET,
  TryFairSwipe,
} from "@/features/try-fair/components/map/try-fair-swipe";
import { PredictionClassStyle } from "@/features/try-fair/utils/prediction-classes";
import type { FeatureFeedbackState } from "@/features/feedback";
import { ChoroplethBucket } from "@/features/try-fair/utils/helpers";
import { TryFairChoroplethLegend } from "@/features/try-fair/components/map/chloropleth-legend";
import { TryFairPointsLegend } from "@/features/try-fair/components/map/points-legend";
import { TryFairPolygonLegend } from "@/features/try-fair/components/map/polygon-legend";
import { FitToBounds, ZoomControls } from "@/components/map/controls";
import { InfoIcon } from "@/components/ui/icons";
import { ToolTip } from "@/components/ui/tooltip";
import {
  PREDICTION_LAYER_IDS,
  TRY_FAIR_INITIAL_MAP_ZOOM,
} from "@/features/try-fair/utils/common";
import { TRY_FAIR_FLY_TO_ANIMATION } from "@/config";
import { getTileZoomForResolution } from "@/features/try-fair/utils/tile-math";
import { TryFairLayerControl } from "@/features/try-fair/components/map/try-fair-layer-control";
import useScreenSize from "@/hooks/use-screen-size";
import { mapFitPadding } from "@/features/try-fair/utils/map-fit-padding";
import { LocateGridIcon } from "@/components/ui/icons/locate-grid-icon";
import { TryFairDownloadButton } from "@/features/try-fair/components/map/try-fair-download-button";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/utils";
import type { PredictResult } from "@/features/try-fair/hooks/use-fair-predict";

// When the fly-to animation is disabled (VITE_TRY_FAIR_FLY_TO_ANIMATION=false)
// the camera jumps to the grid instantly instead of easing; otherwise MapLibre
// uses its default animated transition.
const FLY_TO_OPTIONS = TRY_FAIR_FLY_TO_ANIMATION ? {} : { duration: 0 };

type TryFairMapProps = {
  map: Map | null;
  mapContainerRef: RefObject<HTMLDivElement | null>;
  outputType: TryFairMapOutputType;
  tileServerURL: string;
  tileLoading: boolean;
  tileServiceValid: boolean;
  onBBoxChange: (bbox: BBOX, tileZoom: number) => void;
  predictions: GeoJSON.FeatureCollection | null;
  predictionBBox: BBOX | null;
  predictionGridZoom?: number | null;
  hasNoResults?: boolean;
  imageryCenter?: [number, number];
  resolution?: TryFairResolution | number;
  isPredicting?: boolean;
  preImageryUrl?: string | null;
  /** Left and right swipe labels for `preImageryUrl`. */
  preImageryLabels?: [string, string];
  /** Another result shown left of the swipe divider, with the left and right labels. */
  comparison?: { result: PredictResult; labels: [string, string] } | null;
  predictionClassStyle?: PredictionClassStyle | null;
  isFeedbackOpen?: boolean;
  /** Marks on `predictions`, also drawn left of the pre/post swipe. */
  feedback?: FeatureFeedbackState;
  canMarkFeatures?: boolean;
  canFitToBounds: boolean;
  /** Opens the guided "how it works" tour. */
  onHelp?: () => void;
  /**
   * Off when the Results card shows the counts instead. The cluster legend
   * (its colour buckets) always shows.
   */
  showLegend?: boolean;
  /** Off until imagery is chosen: the map then doesn't show the grid and stays on `imageryCenter`. */
  hasImagery?: boolean;
  /** Shown over the map while nothing is chosen. */
  notice?: string;
};

const mapActionButtonClassName =
  "size-8 p-1.5 bg-white rounded-[4px] border-0 flex items-center justify-center text-dark";

export const TryFairMap = ({
  map,
  mapContainerRef,
  outputType,
  tileServerURL,
  tileServiceValid,
  onBBoxChange,
  predictions,
  predictionBBox,
  predictionGridZoom,
  hasNoResults = false,
  imageryCenter,
  resolution,
  isPredicting = false,
  preImageryUrl,
  preImageryLabels,
  comparison,
  predictionClassStyle,
  isFeedbackOpen = false,
  feedback,
  canMarkFeatures = false,
  canFitToBounds,
  onHelp,
  showLegend = true,
  hasImagery = true,
  notice,
}: TryFairMapProps) => {
  const { isSmallViewport } = useScreenSize();
  const [choroplethBuckets, setChoroplethBuckets] = useState<
    ChoroplethBucket[] | null
  >(null);
  // True while the imagery raster tiles are actually fetching, so we can show a
  // spinner over the map instead of a blank canvas when imagery changes.
  const [imageryLoading, setImageryLoading] = useState(false);
  const gridBBoxRef = useRef<BBOX | null>(null);
  const fitPendingRef = useRef(false);

  const handleFitToGrid = useCallback(() => {
    if (!canFitToBounds) return;
    const bbox = gridBBoxRef.current;
    if (!map || !bbox) {
      fitPendingRef.current = true;
      return;
    }

    map.resize();
    // A flight to another place takes seconds and passes through a world view; jump there.
    const isInView = map
      .getBounds()
      .contains([(bbox[0] + bbox[2]) / 2, (bbox[1] + bbox[3]) / 2]);
    map.fitBounds([bbox[0], bbox[1], bbox[2], bbox[3]], {
      padding: mapFitPadding(isSmallViewport),
      essential: true,
      ...(isInView ? FLY_TO_OPTIONS : { duration: 0 }),
    });
  }, [map, canFitToBounds, isSmallViewport]);

  const handleBBoxChange = useCallback(
    (bbox: BBOX, tileZoom: number) => {
      gridBBoxRef.current = bbox;
      onBBoxChange(bbox, tileZoom);
      // If a resolution change (or a deferred initial fit) is pending, fit now
      // that the grid has recalculated. handleFitToGrid resizes then fits.
      if (fitPendingRef.current) {
        fitPendingRef.current = false;
        handleFitToGrid();
      }
    },
    [onBBoxChange, handleFitToGrid],
  );

  // When resolution or imagery center changes, flag that we want to fit once
  // the grid recalculates. The grid recenters asynchronously (via useTileGrid),
  // and handleBBoxChange fires fitBounds when the flag is set.
  const prevResolutionRef = useRef(resolution);
  const prevImageryCenterRef = useRef(imageryCenter);
  useEffect(() => {
    if (resolution !== prevResolutionRef.current) {
      prevResolutionRef.current = resolution;
      fitPendingRef.current = true;
    }
    if (imageryCenter !== prevImageryCenterRef.current) {
      prevImageryCenterRef.current = imageryCenter;
      fitPendingRef.current = true;
    }
  }, [resolution, imageryCenter]);

  useEffect(() => {
    if (!map) return;
    if (isPredicting) {
      map.dragPan.disable();
      map.dragRotate.disable();
      map.scrollZoom.disable();
      map.boxZoom.disable();
      map.doubleClickZoom.disable();
      map.keyboard.disable();
      map.touchZoomRotate.disable();
      map.touchPitch.disable();
    } else {
      map.dragPan.enable();
      map.dragRotate.enable();
      map.scrollZoom.enable();
      map.boxZoom.enable();
      map.doubleClickZoom.enable();
      map.keyboard.enable();
      map.touchZoomRotate.enable();
      map.touchPitch.enable();
    }
  }, [map, isPredicting]);

  useEffect(() => {
    if (!map || hasImagery || !imageryCenter) return;
    map.jumpTo({ center: imageryCenter, zoom: TRY_FAIR_INITIAL_MAP_ZOOM });
  }, [map, hasImagery, imageryCenter]);

  const hasPredictions = Boolean(predictions?.features?.length);

  const legend =
    outputType === TryFairMapOutputType.CLUSTER ? (
      <TryFairChoroplethLegend buckets={choroplethBuckets} />
    ) : outputType === TryFairMapOutputType.POINTS ? (
      <TryFairPointsLegend
        predictions={predictions}
        classStyle={predictionClassStyle}
      />
    ) : outputType === TryFairMapOutputType.POLYGON ? (
      <TryFairPolygonLegend
        predictions={predictions}
        classStyle={predictionClassStyle}
      />
    ) : null;

  return (
    <div className="relative isolate w-full h-full overflow-hidden">
      <MapComponent
        map={map}
        mapContainerRef={mapContainerRef}
        hasTileServiceLayer={tileServiceValid}
        tileServiceURL={tileServiceValid ? tileServerURL : undefined}
        showTileBoundaries
        tileBoundaryZoom={getTileZoomForResolution(resolution)}
        zoomControls={false}
        basemaps
        onTileServiceFitToBounds={handleFitToGrid}
        onTileServiceLoadingChange={setImageryLoading}
      />

      {imageryLoading && (
        <div
          className="absolute inset-0 z-[5] flex items-center justify-center bg-white/40 pointer-events-none"
          aria-live="polite"
          aria-busy="true"
        >
          <Spinner style={{ fontSize: "2.5rem" }} />
        </div>
      )}

      <TryFairSwipe
        map={map}
        preImageryUrl={comparison?.result.imageUri ?? preImageryUrl}
        predictions={comparison?.result.predictions ?? predictions}
        predictionBBox={comparison?.result.bbox ?? predictionBBox}
        predictionGridZoom={
          comparison?.result.gridZoom ?? predictionGridZoom ?? undefined
        }
        outputType={outputType}
        classStyle={predictionClassStyle}
        labels={comparison?.labels ?? preImageryLabels}
        labelInset={SWIPE_LABEL_INSET[isSmallViewport ? "phone" : "desktop"]}
        feedback={comparison ? null : feedback}
        canMark={canMarkFeatures}
      />

      <TryFairPredictionsLayer
        map={map}
        predictions={predictions}
        predictionBBox={predictionBBox}
        predictionGridZoom={predictionGridZoom ?? undefined}
        outputType={outputType}
        onChoroplethBucketsChange={setChoroplethBuckets}
        classStyle={predictionClassStyle}
        isFeedbackOpen={isFeedbackOpen}
      />

      {notice && (
        <div className="absolute left-1/2 top-1/2 z-[5] -translate-x-1/2 -translate-y-1/2 pointer-events-none whitespace-nowrap rounded-full border border-gray-border bg-white px-3 py-1.5 text-xs font-medium text-dark shadow-md">
          {notice}
        </div>
      )}

      {map && hasImagery && (
        <TryFairDraggableGrid
          map={map}
          mapContainerRef={mapContainerRef}
          onBBoxChange={handleBBoxChange}
          center={imageryCenter}
          resolution={resolution}
          isPredicting={isPredicting}
          hasNoResults={hasNoResults}
          outputType={outputType}
          predictionBBox={predictionBBox}
          predictionGridZoom={predictionGridZoom}
          classStyle={predictionClassStyle}
          isFeedbackOpen={isFeedbackOpen}
        />
      )}

      {map && (
        <div className="absolute top-5 right-3 map-elements-z-index flex flex-col gap-y-4">
          {/* Group 1: Zoom In, Zoom Out, Fit to bounds */}
          <div className="flex bg-white rounded-[4px] border border-gray-border md:border-0 shadow-sm flex-col gap-y-0">
            <ZoomControls
              map={map}
              rounded={false}
              className="gap-y-0"
              buttonClassName="size-8 p-1.5 bg-white border-0 flex items-center justify-center text-dark rounded-none"
              zoomInClassName="border-b text-dark border-[#E4E4E4] border-t-0 border-x-0 rounded-t-[4px]"
              zoomOutClassName="border-b text-dark border-[#E4E4E4] border-t-0 border-x-0 rounded-none"
              iconClassName="size-4 p-0 text-base leading-none"
            />
            <FitToBounds
              map={map}
              BoundsIcon={<LocateGridIcon className="size-5" />}
              bounds={null}
              onClick={handleFitToGrid}
              tooltipContent="Zoom to grid bounds"
              rounded={false}
              buttonClassName={cn(
                "size-8 p-1.5 bg-white border-0 flex items-center justify-center text-dark rounded-b-[4px] rounded-t-none",
                !canFitToBounds && "cursor-not-allowed text-light-gray",
              )}
            />
          </div>

          {/* Group 2: Layer control, Download predictions */}
          <div className="flex bg-white rounded-[4px] border border-gray-border md:border-0 shadow-sm flex-col gap-y-0">
            <TryFairLayerControl
              map={map}
              hasActivePrediction={hasPredictions}
              hasTileServiceLayer={tileServiceValid}
              predictionLayerIds={PREDICTION_LAYER_IDS}
              className="border-[#E4E4E4] md:border-b md:rounded-b-none lg:border-b-0 lg:rounded-b-[4px]"
            />

            {/* Phones download from the map menu, and from lg the header has the button. */}
            <div className="hidden md:block lg:hidden">
              <TryFairDownloadButton
                predictions={predictions}
                outputType={outputType}
                predictionBBox={predictionBBox}
                predictionGridZoom={predictionGridZoom}
                className="border-0 rounded-b-[4px] rounded-t-none"
              />
            </div>
          </div>

          {onHelp && (
            <ToolTip content="Take the tour">
              <button
                type="button"
                onClick={onHelp}
                aria-label="Take the tour"
                className={mapActionButtonClassName}
              >
                <InfoIcon className="size-5" />
              </button>
            </ToolTip>
          )}
        </div>
      )}

      {/* No legend when the Results card shows the counts instead, except
          the cluster legend, whose colour buckets aren't explained elsewhere. */}
      {legend &&
        (showLegend || outputType === TryFairMapOutputType.CLUSTER) &&
        !isSmallViewport &&
        legend}
      {legend &&
        (showLegend || outputType === TryFairMapOutputType.CLUSTER) &&
        isSmallViewport &&
        hasPredictions && (
          // Under the Mode/Menu chips and the swipe labels, clear of the settings sheet.
          <div
            className={`absolute left-3 z-10 ${comparison?.result.imageUri || preImageryUrl ? "top-24" : "top-14"}`}
          >
            {legend}
          </div>
        )}
    </div>
  );
};

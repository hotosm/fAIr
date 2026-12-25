import { TryFairMapOutputType } from "@/enums";
import { errorMessages } from "@/constants";
import { MapComponent, ZoomControls } from "@/components/map";
import {
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
} from "react";
import { useMapInstance } from "@/hooks/use-map-instance";
import { showErrorToast } from "@/utils";
import { BBOX } from "@/types";
import { Spinner } from "@/components/ui/spinner";
import { TryFairPredictionsLayer } from "@/features/try-fair/components/map/try-fair-prediction-results";
import {
  SWIPE_LABEL_INSET,
  TryFairSwipe,
} from "@/features/try-fair/components/map/try-fair-swipe";
import {
  getSecondaryImagery,
  inputLabel,
} from "@/features/try-fair/utils/common";
import { TryFairPolygonLegend } from "@/features/try-fair/components/map/polygon-legend";
import { TryFairPointsLegend } from "@/features/try-fair/components/map/points-legend";
import { skipToken, useQuery } from "@tanstack/react-query";
import { useStacModelItem } from "@/features/try-fair/hooks/use-base-models";
import { getPredictionClassStyle } from "@/features/try-fair/utils/prediction-classes";
import useScreenSize from "@/hooks/use-screen-size";
import {
  applyResultFilter,
  type ResultFilter,
} from "@/features/user-profile/components/map-requests/result-filters";
import {
  FeatureFeedbackLayer,
  type FeatureFeedbackState,
} from "@/features/feedback";

/**
 * Computes a tight [west, south, east, north] bbox from every coordinate in a
 * FeatureCollection. Returns null for empty or geometry-less collections.
 * Used as a fallback when the prediction record carries no bbox or geometry.
 */
const bboxFromFeatureCollection = (
  fc: GeoJSON.FeatureCollection,
): BBOX | null => {
  let west = Infinity,
    south = Infinity,
    east = -Infinity,
    north = -Infinity;

  const visit = (
    coords: number[] | number[][] | number[][][] | number[][][][],
  ) => {
    if (typeof coords[0] === "number") {
      const [lng, lat] = coords as number[];
      if (lng < west) west = lng;
      if (lng > east) east = lng;
      if (lat < south) south = lat;
      if (lat > north) north = lat;
    } else {
      (coords as (number[] | number[][] | number[][][])[]).forEach((c) =>
        visit(c as number[] | number[][] | number[][][]),
      );
    }
  };

  for (const f of fc.features) {
    if (!f.geometry) continue;
    const geom = f.geometry as GeoJSON.Geometry;
    if (geom.type === "GeometryCollection") continue;
    visit(
      (
        geom as
          | GeoJSON.Point
          | GeoJSON.LineString
          | GeoJSON.Polygon
          | GeoJSON.MultiPoint
          | GeoJSON.MultiLineString
          | GeoJSON.MultiPolygon
      ).coordinates as number[] | number[][] | number[][][] | number[][][][],
    );
  }

  if (!isFinite(west)) return null;
  return [west, south, east, north];
};

/** The result's features once loaded, else `fallback`; a request over a whole scene can find a small result. */
export const resultFitBox = (
  predictions: GeoJSON.FeatureCollection | null,
  fallback: BBOX | null,
): BBOX | null =>
  (predictions && bboxFromFeatureCollection(predictions)) ?? fallback;

// Cached by URL; the parent query keeps geojsonUrl stable, so returning to the tab shows no loading flash.
export const useResultFeatures = (geojsonUrl: string | undefined) =>
  useQuery<GeoJSON.FeatureCollection>({
    queryKey: ["geojson", geojsonUrl],
    queryFn: geojsonUrl
      ? async () => {
          // fetch rejects when the server can't be reached; that also needs the message.
          const res = await fetch(geojsonUrl).catch((error: unknown) => {
            showErrorToast(undefined, errorMessages.RESULTS_LOAD_FAILURE);
            throw error;
          });
          if (!res.ok) {
            showErrorToast(undefined, errorMessages.RESULTS_LOAD_FAILURE);
            throw new Error(String(res.status));
          }
          return res.json() as Promise<GeoJSON.FeatureCollection>;
        }
      : skipToken,
    // Each failure shows a message, so a retry would show it twice.
    retry: false,
    staleTime: Infinity,
    gcTime: Infinity,
    refetchOnWindowFocus: false,
  });

/** The result's features that pass the filter; the map and its marks share them. */
export const useShownResultFeatures = (
  geojsonUrl: string | undefined,
  filter: ResultFilter,
) => {
  const { data: predictions = null } = useResultFeatures(geojsonUrl);
  // Slider drags rebuild the map source, so they wait for the controls to settle.
  const deferredFilter = useDeferredValue(filter);
  return useMemo(
    () => predictions && applyResultFilter(predictions, deferredFilter),
    [predictions, deferredFilter],
  );
};

export const MapRequestResultMap = ({
  geojsonUrl,
  imageryUrl,
  outputType,
  bounds,
  gridZoom,
  modelStacId,
  inputImagery,
  shownPredictions,
  feedback,
  canMark,
  multiSelect = false,
}: {
  geojsonUrl: string;
  imageryUrl: string;
  outputType: TryFairMapOutputType;
  bounds: BBOX | null;
  gridZoom?: number;
  modelStacId: string;
  inputImagery?: Record<string, string>;
  /** The features left after the result filters. */
  shownPredictions: GeoJSON.FeatureCollection | null;
  feedback: FeatureFeedbackState;
  canMark: boolean;
  multiSelect?: boolean;
}) => {
  const { isSmallViewport } = useScreenSize();
  const { mapContainerRef, map } = useMapInstance(false, false);
  const mapWrapperRef = useRef<HTMLDivElement>(null);
  const { data: modelItem, error: modelItemError } =
    useStacModelItem(modelStacId);
  useEffect(() => {
    if (modelItemError) showErrorToast(modelItemError);
  }, [modelItemError]);
  const classStyle = useMemo(
    () => getPredictionClassStyle(modelItem),
    [modelItem],
  );

  const {
    data: predictions = null,
    isPending: resultsLoading,
    isError: resultsFailed,
  } = useResultFeatures(geojsonUrl);

  // Derive a fallback bbox from the loaded predictions so the polygon/points
  // layers still have a usable extent even when prediction.bbox is absent.
  const effectiveBounds: BBOX | null = useMemo(() => {
    if (bounds) return bounds;
    if (!predictions) return null;
    return bboxFromFeatureCollection(predictions);
  }, [bounds, predictions]);

  // An empty imageUri keeps the preview's pre-imagery out, so the swipe shows what the request sent.
  const [secondaryImagery] = modelItem
    ? getSecondaryImagery(modelItem, "", inputImagery)
    : [];

  const fitBox = useMemo(
    () => resultFitBox(predictions, effectiveBounds),
    [predictions, effectiveBounds],
  );

  const fitToResult = useCallback(() => {
    if (!map || !fitBox) return;
    map.resize();
    map.fitBounds([fitBox[0], fitBox[1], fitBox[2], fitBox[3]], {
      padding: 20,
      maxZoom: 18,
      duration: 0,
      animate: false,
      essential: true,
    });
  }, [map, fitBox]);

  useEffect(fitToResult, [fitToResult]);

  return (
    <div ref={mapWrapperRef} className="relative h-full w-full overflow-hidden">
      <MapComponent
        hasTileServiceLayer
        basemaps
        zoomControls={false}
        tileServiceURL={imageryUrl}
        onTileServiceFitToBounds={fitToResult}
        mapContainerRef={mapContainerRef}
        map={map}
      >
        {map && (
          <div className="absolute top-5 right-3 map-elements-z-index flex flex-col gap-y-4">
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
            </div>
          </div>
        )}

        <TryFairSwipe
          map={map}
          preImageryUrl={secondaryImagery?.url}
          predictions={shownPredictions}
          predictionBBox={effectiveBounds}
          predictionGridZoom={gridZoom}
          outputType={outputType}
          classStyle={classStyle}
          labelInset={SWIPE_LABEL_INSET[isSmallViewport ? "phone" : "desktop"]}
          feedback={feedback}
          canMark={canMark}
          labels={
            secondaryImagery && modelItem
              ? [
                  inputLabel(secondaryImagery.input),
                  inputLabel(modelItem.properties["mlm:input"][0]),
                ]
              : undefined
          }
        />

        <TryFairPredictionsLayer
          map={map}
          predictions={shownPredictions}
          predictionBBox={effectiveBounds}
          predictionGridZoom={gridZoom}
          outputType={outputType}
          classStyle={classStyle}
          isFeedbackOpen={feedback.selectedIds.length > 0}
        />

        {!isSmallViewport &&
          (outputType === TryFairMapOutputType.POINTS ? (
            <TryFairPointsLegend
              predictions={shownPredictions}
              classStyle={classStyle}
            />
          ) : outputType === TryFairMapOutputType.POLYGON ? (
            <TryFairPolygonLegend
              predictions={shownPredictions}
              classStyle={classStyle}
            />
          ) : null)}
      </MapComponent>

      <FeatureFeedbackLayer
        map={map}
        containerRef={mapWrapperRef}
        predictions={shownPredictions}
        feedback={feedback}
        enabled={canMark}
        multiSelect={multiSelect}
        classStyle={classStyle}
      />

      {/* Only show on first load — once predictions are cached this never shows again. */}
      {resultsLoading && !predictions && (
        <div
          className="pointer-events-none absolute inset-0 z-[5] flex items-center justify-center bg-white/40"
          aria-live="polite"
          aria-busy="true"
        >
          <Spinner style={{ fontSize: "2.5rem" }} />
        </div>
      )}
      {resultsFailed && (
        <p
          role="alert"
          className="absolute left-1/2 top-1/2 z-[5] w-max max-w-[calc(100%-1.5rem)] -translate-x-1/2 -translate-y-1/2 md:left-[calc(50%+158px)] md:max-w-[calc(100%-340px)] rounded-full border border-gray-border bg-white px-3 py-1.5 text-xs font-medium text-dark shadow-md"
        >
          {errorMessages.RESULTS_LOAD_FAILURE}
        </p>
      )}
    </div>
  );
};

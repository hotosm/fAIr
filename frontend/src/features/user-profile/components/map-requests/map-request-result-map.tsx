import { TryFairMapOutputType } from "@/enums";
import { errorMessages } from "@/constants";
import {
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  type ReactNode,
} from "react";
import { useMapInstance } from "@/hooks/use-map-instance";
import { showErrorToast } from "@/utils";
import { BBOX } from "@/types";
import { MapSkeleton } from "@/components/map/map-skeleton";
import { ResultMap } from "@/features/try-fair/components/map/result-map";
import { SWIPE_LABEL_INSET } from "@/features/try-fair/components/map/try-fair-swipe";
import {
  getSecondaryImagery,
  inputLabel,
  PREDICTION_LAYER_IDS,
} from "@/features/try-fair/utils/common";
import { skipToken, useQuery } from "@tanstack/react-query";
import { useStacModelItem } from "@/features/try-fair/hooks/use-base-models";
import { useIsDrawing } from "@/features/try-fair/hooks/use-is-drawing";
import { getPredictionClassStyle } from "@/features/try-fair/utils/prediction-classes";
import useScreenSize from "@/hooks/use-screen-size";
import {
  applyResultFilter,
  NO_RESULT_FILTER,
  resultFilterExpression,
  type ResultFilter,
} from "@/features/user-profile/components/map-requests/result-filters";
import { tileLegendItems } from "@/features/user-profile/components/map-requests/result-tiles";
import { TryFairLayerControl } from "@/features/try-fair/components/map/try-fair-layer-control";
import { OSM_BASEMAP_LAYER_ID, TMS_LAYER_ID } from "@/config";
import type { Map } from "maplibre-gl";
import {
  FeatureFeedbackLayer,
  type FeatureFeedbackState,
} from "@/features/feedback";

/** Shows every layer the layer control can hide, for when the control goes away. */
export const showAllLayers = (map: Map) =>
  [...PREDICTION_LAYER_IDS, TMS_LAYER_ID, OSM_BASEMAP_LAYER_ID].forEach(
    (id) => {
      if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", "visible");
    },
  );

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

// Cached by URL; the parent query keeps geojsonUrl stable.
export const useResultFeatures = (
  geojsonUrl: string | undefined,
  failureMessage = errorMessages.RESULTS_LOAD_FAILURE,
) =>
  useQuery<GeoJSON.FeatureCollection>({
    queryKey: ["geojson", geojsonUrl],
    queryFn: geojsonUrl
      ? async () => {
          // fetch rejects when the server can't be reached; that also needs the message.
          const res = await fetch(geojsonUrl).catch((error: unknown) => {
            showErrorToast(undefined, failureMessage);
            throw error;
          });
          if (!res.ok) {
            showErrorToast(undefined, failureMessage);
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
  tilesUrl,
  filter = NO_RESULT_FILTER,
  showLayers = false,
  imageryName,
  belowLegend,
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
  /** Set for a large result, which is drawn from these tiles with `filter`. */
  tilesUrl?: string;
  filter?: ResultFilter;
  /** Adds the Start Mapping layer control: imagery, results and basemap. */
  showLayers?: boolean;
  imageryName?: string;
  belowLegend?: ReactNode;
}) => {
  const { isSmallViewport } = useScreenSize();
  const { mapContainerRef, map } = useMapInstance(true, false);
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
    isPending,
    isError: resultsFailed,
  } = useResultFeatures(tilesUrl ? undefined : geojsonUrl);
  const resultsLoading = !tilesUrl && isPending;
  // Slider drags refilter every drawn tile, so they wait for the controls to settle.
  const deferredFilter = useDeferredValue(filter);
  const tileFilter = useMemo(
    () => resultFilterExpression(deferredFilter),
    [deferredFilter],
  );
  const tiles = useMemo(
    () => (tilesUrl ? { url: tilesUrl, filter: tileFilter } : null),
    [tilesUrl, tileFilter],
  );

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

  const isDrawing = useIsDrawing(map, shownPredictions);

  useEffect(() => {
    if (map && !showLayers) showAllLayers(map);
  }, [map, showLayers]);

  return (
    <div ref={mapWrapperRef} className="relative h-full w-full overflow-hidden">
      <ResultMap
        map={map}
        mapContainerRef={mapContainerRef}
        tileServiceURL={imageryUrl}
        onTileServiceFitToBounds={fitToResult}
        predictions={shownPredictions}
        predictionBBox={effectiveBounds}
        predictionGridZoom={gridZoom}
        outputType={outputType}
        classStyle={classStyle}
        tiles={tiles}
        legendItems={tiles ? tileLegendItems(classStyle) : undefined}
        legendOnPhones
        belowLegend={belowLegend}
        layers={
          showLayers && (
            <TryFairLayerControl
              map={map}
              hasActivePrediction={!!tiles || !!predictions?.features.length}
              hasTileServiceLayer={!!imageryUrl}
              predictionLayerIds={PREDICTION_LAYER_IDS}
              imageryLabel={imageryName}
            />
          )
        }
        isFeedbackOpen={feedback.selectedIds.length > 0}
        swipe={{
          preImageryUrl: secondaryImagery?.url,
          labelInset: SWIPE_LABEL_INSET[isSmallViewport ? "phone" : "desktop"],
          feedback,
          canMark,
          labels:
            secondaryImagery && modelItem
              ? [
                  inputLabel(secondaryImagery.input),
                  inputLabel(modelItem.properties["mlm:input"][0]),
                ]
              : undefined,
        }}
      />

      <FeatureFeedbackLayer
        map={map}
        containerRef={mapWrapperRef}
        predictions={shownPredictions}
        feedback={feedback}
        enabled={canMark}
        multiSelect={multiSelect}
        classStyle={classStyle}
      />

      {(resultsLoading || isDrawing) && <MapSkeleton />}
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

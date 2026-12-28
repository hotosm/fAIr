import { useTryFairParams } from "@/features/try-fair/hooks/use-try-fair-params";
import { useAuth } from "@/app/providers/auth-provider";
import { useShowHoverDetails } from "@/features/try-fair/hooks/use-show-hover-details";
import { TryFairMapOutputType } from "@/enums/try-fair";
import { BBOX } from "@/types";
import { ExpressionSpecification, Map, MapMouseEvent } from "maplibre-gl";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  buildChoropleth,
  computeChoroplethBuckets,
  toPointCollection,
} from "@/features/try-fair/utils/helpers";
import {
  buildClassColorExpression,
  describePredictedFeature,
  PredictionClassStyle,
} from "@/features/try-fair/utils/prediction-classes";

export const SOURCE_ID = "try-fair-predictions";
const FILL_LAYER = "try-fair-predictions-fill";
const CASING_LAYER = "try-fair-predictions-casing";
const OUTLINE_LAYER = "try-fair-predictions-outline";
const CIRCLE_LAYER = "try-fair-predictions-circle";
const CLUSTER_LAYER = "try-fair-predictions-cluster";
const CLUSTER_COUNT_LAYER = "try-fair-predictions-cluster-count";
const CHOROPLETH_FILL_LAYER = "try-fair-predictions-choropleth-fill";
const CHOROPLETH_OUTLINE_LAYER = "try-fair-predictions-choropleth-outline";
export const POINT_SOURCE_ID = `${SOURCE_ID}-points`;
/** Tippecanoe names the layer after the GeoJSON file it reads, predictions.geojson. */
const TILE_LAYER = "predictions";
const GEOMETRY_FILTERS: Record<string, ExpressionSpecification | null> = {
  // MapLibre fills LineStrings as if closed, so road predictions need the filter.
  [FILL_LAYER]: ["==", ["geometry-type"], "Polygon"],
  [CASING_LAYER]: null,
  [OUTLINE_LAYER]: null,
  [CIRCLE_LAYER]: ["==", ["geometry-type"], "Point"],
};

const tileLayerFilter = (
  layerId: string,
  resultFilter: ExpressionSpecification | null,
): ExpressionSpecification | undefined => {
  const geometry = GEOMETRY_FILTERS[layerId];
  if (geometry && resultFilter) return ["all", geometry, resultFilter];
  return geometry ?? resultFilter ?? undefined;
};

export const ALL_LAYER_IDS = [
  FILL_LAYER,
  CASING_LAYER,
  OUTLINE_LAYER,
  CIRCLE_LAYER,
  CLUSTER_LAYER,
  CLUSTER_COUNT_LAYER,
  CHOROPLETH_FILL_LAYER,
  CHOROPLETH_OUTLINE_LAYER,
];

const removeLayers = (map: Map) => {
  ALL_LAYER_IDS.forEach((id) => {
    if (map.getLayer(id)) map.removeLayer(id);
  });
  if (map.getSource(SOURCE_ID)) map.removeSource(SOURCE_ID);
  if (map.getSource(POINT_SOURCE_ID)) map.removeSource(POINT_SOURCE_ID);
};

type Props = {
  map: Map | null;
  predictions: GeoJSON.FeatureCollection | null;
  predictionBBox: BBOX | null;
  predictionGridZoom?: number;
  outputType: TryFairMapOutputType;
  onChoroplethBucketsChange?: (
    buckets: ReturnType<typeof computeChoroplethBuckets> | null,
  ) => void;
  /** When set and `colored`, features are coloured by their predicted class. */
  classStyle?: PredictionClassStyle | null;
  isFeedbackOpen?: boolean;
  /** Draws the result from its PMTiles instead of `predictions`, with the result filters applied. */
  tiles?: { url: string; filter: ExpressionSpecification | null } | null;
};

type HoverTooltip = {
  x: number;
  y: number;
  rows: { label: string; value: string }[];
} | null;

export const TryFairPredictionsLayer = ({
  map,
  predictions,
  predictionBBox,
  predictionGridZoom,
  outputType,
  onChoroplethBucketsChange,
  classStyle,
  isFeedbackOpen = false,
  tiles = null,
}: Props) => {
  const tilesUrl = tiles?.url;
  const tileFilter = tiles?.filter ?? null;
  // Read when the layers are added; later changes only update their filters.
  const tileFilterRef = useRef(tileFilter);
  tileFilterRef.current = tileFilter;
  const { mappingMode } = useTryFairParams();
  const { isAuthenticated } = useAuth();
  const showHoverDetails = useShowHoverDetails();
  const showFeatureDetails =
    isAuthenticated &&
    mappingMode === "advanced" &&
    !isFeedbackOpen &&
    showHoverDetails;
  const { choropleth, buckets } = useMemo(() => {
    if (
      outputType !== TryFairMapOutputType.CLUSTER ||
      !predictions ||
      !predictionBBox
    ) {
      return { choropleth: null, buckets: null };
    }
    const fc = buildChoropleth(
      predictions,
      predictionBBox,
      predictionGridZoom ?? undefined,
    );
    return { choropleth: fc, buckets: computeChoroplethBuckets(fc) };
  }, [outputType, predictions, predictionBBox, predictionGridZoom]);

  // Push buckets up to the parent for the legend
  useEffect(() => {
    onChoroplethBucketsChange?.(buckets);
  }, [buckets, onChoroplethBucketsChange]);

  const [tooltip, setTooltip] = useState<HoverTooltip>(null);
  // Keep a ref so event handlers always read the latest map without stale closure
  const mapRef = useRef<Map | null>(null);
  mapRef.current = map;

  useEffect(() => {
    if (!map || !map.getStyle()) return;
    removeLayers(map);
    if (!tilesUrl && !predictions?.features.length) return;

    // Colour features by their predicted class when a coloured class style is
    // provided; otherwise fall back to the default single colour.
    const polygonColor = classStyle?.colored
      ? buildClassColorExpression(classStyle)
      : "#A243DC";
    const circleColor = classStyle?.colored
      ? buildClassColorExpression(classStyle)
      : "#A147D8";

    // ── Polygon ──────────────────────────────────────────────────────────────
    if (tilesUrl || outputType === TryFairMapOutputType.POLYGON) {
      map.addSource(
        SOURCE_ID,
        tilesUrl
          ? { type: "vector", url: `pmtiles://${tilesUrl}` }
          : // generateId gives each rendered feature its index in `predictions`, so
            // feature-level feedback can map a click back to the source feature.
            { type: "geojson", data: predictions!, generateId: true },
      );
      const layer = (id: string) => {
        const filter = tileLayerFilter(
          id,
          tilesUrl ? tileFilterRef.current : null,
        );
        return {
          id,
          source: SOURCE_ID,
          ...(tilesUrl && { "source-layer": TILE_LAYER }),
          ...(filter && { filter }),
        };
      };
      map.addLayer({
        ...layer(FILL_LAYER),
        type: "fill",
        paint: { "fill-color": polygonColor, "fill-opacity": 0.3 },
      });
      map.addLayer({
        ...layer(CASING_LAYER),
        type: "line",
        paint: {
          "line-color": "#ffffff",
          "line-width": 3,
          "line-opacity": 0.9,
        },
      });
      map.addLayer({
        ...layer(OUTLINE_LAYER),
        type: "line",
        paint: { "line-color": polygonColor, "line-width": 1.5 },
      });
      map.addLayer({
        ...layer(CIRCLE_LAYER),
        type: "circle",
        paint: {
          "circle-radius": 4,
          "circle-color": circleColor,
          "circle-stroke-color": "#ffffff",
          "circle-stroke-width": 1.5,
        },
      });

      // ── Points ───────────────────────────────────────────────────────────────
    } else if (outputType === TryFairMapOutputType.POINTS) {
      if (!map.getSource(POINT_SOURCE_ID)) {
        map.addSource(POINT_SOURCE_ID, {
          type: "geojson",
          data: toPointCollection(predictions!),
        });
      }
      map.addLayer({
        id: CIRCLE_LAYER,
        type: "circle",
        source: POINT_SOURCE_ID,
        paint: {
          "circle-radius": 4,
          "circle-color": circleColor,
          "circle-stroke-color": "#ffffff",
          "circle-stroke-width": 1.5,
        },
      });

      // ── Choropleth ───────────────────────────────────────────────────────────
    } else if (outputType === TryFairMapOutputType.CLUSTER) {
      if (!choropleth || !buckets) return;

      map.addSource(SOURCE_ID, { type: "geojson", data: choropleth });

      // Build a dynamic step expression: stops are each bucket's `min` value
      // paired with that bucket's colour. Values below the first stop fall
      // through to the default (transparent — i.e. cells with 0 predictions).
      const stops = buckets.flatMap((b) => [b.min, b.color]);

      map.addLayer({
        id: CHOROPLETH_FILL_LAYER,
        type: "fill",
        source: SOURCE_ID,
        paint: {
          "fill-color": [
            "step",
            ["get", "count"],
            "rgba(0,0,0,0)",
            ...stops,
          ] as ExpressionSpecification,
          "fill-opacity": 0.75,
        },
      });

      // Subtle grid outline so cells are visible even on empty ones
      map.addLayer({
        id: CHOROPLETH_OUTLINE_LAYER,
        type: "line",
        source: SOURCE_ID,
        paint: {
          "line-color": "#7C3AED",
          "line-width": 0.5,
          "line-opacity": 0.4,
        },
      });
    }

    return () => {
      if (map.getStyle()) removeLayers(map);
    };
  }, [
    map,
    predictions,
    predictionBBox,
    outputType,
    choropleth,
    buckets,
    classStyle,
    tilesUrl,
  ]);

  useEffect(() => {
    if (!map || !tilesUrl || !map.getStyle()) return;
    for (const id of Object.keys(GEOMETRY_FILTERS)) {
      if (map.getLayer(id)) map.setFilter(id, tileLayerFilter(id, tileFilter));
    }
  }, [map, tilesUrl, tileFilter]);

  // ── Choropleth hover interactions ──────────────────────────────────────────
  useEffect(() => {
    if (!map || outputType !== TryFairMapOutputType.CLUSTER) {
      setTooltip(null);
      return;
    }

    const handleMouseMove = (e: MapMouseEvent) => {
      const features = map.queryRenderedFeatures(e.point, {
        layers: [CHOROPLETH_FILL_LAYER],
      });
      if (!features.length) {
        setTooltip(null);
        map.getCanvas().style.cursor = "";
        return;
      }
      const count = (features[0].properties?.count as number) ?? 0;
      map.getCanvas().style.cursor = "pointer";
      setTooltip({
        x: e.point.x,
        y: e.point.y,
        rows: [{ label: "Features detected", value: count.toLocaleString() }],
      });
    };

    const handleMouseLeave = () => {
      setTooltip(null);
      map.getCanvas().style.cursor = "";
    };

    map.on("mousemove", CHOROPLETH_FILL_LAYER, handleMouseMove);
    map.on("mouseleave", CHOROPLETH_FILL_LAYER, handleMouseLeave);

    return () => {
      map.off("mousemove", CHOROPLETH_FILL_LAYER, handleMouseMove);
      map.off("mouseleave", CHOROPLETH_FILL_LAYER, handleMouseLeave);
      map.getCanvas().style.cursor = "";
      setTooltip(null);
    };
  }, [map, outputType]);

  useEffect(() => {
    const predictionLayers =
      outputType === TryFairMapOutputType.POINTS
        ? [CIRCLE_LAYER]
        : outputType === TryFairMapOutputType.POLYGON
          ? [FILL_LAYER, CIRCLE_LAYER]
          : null;
    if (!map || !predictionLayers || !showFeatureDetails || !classStyle) {
      setTooltip(null);
      return;
    }

    const handleMouseMove = (e: MapMouseEvent) => {
      const feature = map.queryRenderedFeatures(e.point, {
        layers: predictionLayers,
      })[0];
      const rows = feature
        ? describePredictedFeature(classStyle, feature.properties ?? {})
        : [];
      if (!rows.length) {
        setTooltip(null);
        map.getCanvas().style.cursor = "";
        return;
      }

      map.getCanvas().style.cursor = "pointer";
      setTooltip({ x: e.point.x, y: e.point.y, rows });
    };

    const handleMouseLeave = () => {
      setTooltip(null);
      map.getCanvas().style.cursor = "";
    };

    map.on("mousemove", predictionLayers, handleMouseMove);
    map.on("mouseleave", predictionLayers, handleMouseLeave);

    return () => {
      map.off("mousemove", predictionLayers, handleMouseMove);
      map.off("mouseleave", predictionLayers, handleMouseLeave);
      map.getCanvas().style.cursor = "";
      setTooltip(null);
    };
  }, [map, outputType, showFeatureDetails, classStyle]);

  if (!tooltip) return null;

  return (
    <div
      className="pointer-events-none absolute z-50"
      style={{ left: tooltip.x, top: tooltip.y }}
    >
      {/* Offset so the tooltip doesn't sit directly under the cursor */}
      <div className="relative" style={{ transform: "translate(12px, -50%)" }}>
        <dl className="bg-white border border-gray-border rounded-lg shadow-lg px-3 py-2 space-y-1.5 text-xs">
          {tooltip.rows.map((row, index) => (
            <div key={index} className="flex items-start justify-between gap-3">
              <dt className="text-grey whitespace-nowrap capitalize">
                {row.label}
              </dt>
              <dd className="text-dark font-medium tabular-nums text-right">
                {row.value}
              </dd>
            </div>
          ))}
        </dl>
        <div
          className="absolute top-1/2 -left-[6px] -translate-y-1/2 w-0 h-0"
          style={{
            borderTop: "6px solid transparent",
            borderBottom: "6px solid transparent",
            borderRight: "6px solid white",
          }}
        />
      </div>
    </div>
  );
};

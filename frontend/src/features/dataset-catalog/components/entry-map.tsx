import bbox from "@turf/bbox";
import type { Map } from "maplibre-gl";
import { useEffect, useMemo } from "react";
import { FitToBounds } from "@/components/map";
import { MapSkeleton } from "@/components/map/map-skeleton";
import { LocateGridIcon } from "@/components/ui/icons/locate-grid-icon";
import { ToolTipPlacement, TryFairMapOutputType } from "@/enums";
import { FullScreenButton } from "@/features/dataset-catalog/components/full-screen-button";
import { usePageScrollOverMap } from "@/features/dataset-catalog/hooks/use-page-scroll-over-map";
import type { CatalogEntry } from "@/features/dataset-catalog/types";
import type { ClassShare } from "@/features/dataset-catalog/utils/classes";
import {
  clusterLayers,
  clusterPoints,
  zoomToCluster,
} from "@/features/dataset-catalog/utils/clusters";
import { kindNoun } from "@/features/dataset-catalog/utils/entries";
import { imagerySource } from "@/features/dataset-catalog/utils/overlay-style";
import { ResultMap } from "@/features/try-fair/components/map/result-map";
import { useIsDrawing } from "@/features/try-fair/hooks/use-is-drawing";
import { AOI_OUTLINE_PAINT } from "@/features/try-fair/hooks/use-map-large-area";
import { PREDICTION_LAYER_IDS } from "@/features/try-fair/utils/common";
import { tileLegendItems } from "@/features/user-profile/components/map-requests/result-tiles";
import type { PredictionClassStyle } from "@/features/try-fair/utils/prediction-classes";
import { useMapInstance } from "@/hooks/use-map-instance";
import type { BBOX } from "@/types";

const IMAGERY = "catalog-imagery";
const CLUSTERS = "catalog-feature-clusters";
const AREA = "catalog-area";
/** Roads are long enough to see from further out than buildings or trees. */
const VISIBLE_ZOOM = { lines: 14, others: 16 };
const FRAME =
  "relative h-[300px] overflow-hidden rounded-lg bg-off-white md:h-[460px] lg:h-full lg:min-h-[520px]";
const LABEL_INSET = { top: 12, left: 12 };

/** Rendered before the features, so its layer is added under theirs. */
const ImageryLayer = ({ map, url }: { map: Map | null; url?: string }) => {
  useEffect(() => {
    if (!map || !url) return;
    map.addSource(IMAGERY, imagerySource(url));
    map.addLayer({ id: IMAGERY, type: "raster", source: IMAGERY });
  }, [map]);
  return null;
};

const AreaOutline = ({
  map,
  area,
}: {
  map: Map | null;
  area: GeoJSON.Geometry | null;
}) => {
  useEffect(() => {
    if (!map || !area) return;
    map.addSource(AREA, { type: "geojson", data: area });
    map.addLayer({
      id: AREA,
      type: "line",
      source: AREA,
      paint: AOI_OUTLINE_PAINT,
    });
  }, [map]);
  return null;
};

/** Stands in for the features while the map is too far out to draw them visibly. */
const FeatureClusters = ({
  map,
  features,
  classStyle,
  bounds,
}: {
  map: Map | null;
  features: GeoJSON.FeatureCollection | null;
  classStyle: PredictionClassStyle | null;
  bounds: BBOX | null;
}) => {
  useEffect(() => {
    if (!map || !features?.features.length) return;
    const maxzoom = features.features[0].geometry?.type.endsWith("LineString")
      ? VISIBLE_ZOOM.lines
      : VISIBLE_ZOOM.others;
    map.addSource(CLUSTERS, {
      type: "geojson",
      data: clusterPoints(features),
      cluster: true,
      clusterRadius: 50,
      clusterMaxZoom: maxzoom,
    });
    const layers = clusterLayers(CLUSTERS, CLUSTERS);
    layers.forEach((layer) => map.addLayer({ ...layer, maxzoom }));
    const showFeaturesFrom = (minzoom: number) =>
      PREDICTION_LAYER_IDS.filter((id) => map.getLayer(id)).forEach((id) =>
        map.setLayerZoomRange(id, minzoom, 24),
      );
    showFeaturesFrom(maxzoom);
    const point = `${CLUSTERS}-point`;
    const canvas = map.getCanvas();
    const resetCursor = () => {
      canvas.style.cursor = "";
    };
    const subscriptions = [
      map.on("click", CLUSTERS, ({ features: hits }) => {
        if (hits) void zoomToCluster(map, hits[0]);
      }),
      map.on("click", point, ({ lngLat }) => {
        map.easeTo({ center: lngLat, zoom: 18, duration: 300 });
      }),
      ...[CLUSTERS, point].flatMap((layer) => [
        map.on("mouseenter", layer, () => (canvas.style.cursor = "pointer")),
        map.on("mouseleave", layer, resetCursor),
      ]),
    ];
    return () => {
      subscriptions.forEach((each) => each.unsubscribe());
      resetCursor();
      if (!map.getStyle()) return;
      layers.forEach(({ id }) => map.removeLayer(id));
      map.removeSource(CLUSTERS);
      showFeaturesFrom(0);
    };
    // The features are redrawn when classStyle or bounds change, over the clusters and at every zoom.
  }, [map, features, classStyle, bounds]);
  return null;
};

export const EntryMapSkeleton = () => (
  <figure className={FRAME}>
    <MapSkeleton />
  </figure>
);

const showBounds = (map: Map, bounds: GeoJSON.BBox, duration: number) =>
  map.fitBounds(bounds as BBOX, { padding: 40, maxZoom: 18, duration });

type EntryMapProps = {
  entry: CatalogEntry;
  features: GeoJSON.FeatureCollection | null;
  /** Set for a large result, drawn from these tiles in place of `features`. */
  tilesUrl?: string;
  isLoading: boolean;
  classStyle: PredictionClassStyle | null;
  shares: ClassShare[];
  swipeLabels: [string, string];
};

export const EntryMap = ({
  entry,
  features,
  tilesUrl,
  isLoading,
  classStyle,
  shares,
  swipeLabels,
}: EntryMapProps) => {
  const bounds = useMemo(
    () => (entry.geometry ? (bbox(entry.geometry) as BBOX) : null),
    [entry.geometry],
  );
  const { map, mapContainerRef } = useMapInstance(
    true,
    false,
    "default",
    undefined,
    bounds,
  );
  usePageScrollOverMap(map);

  useEffect(() => {
    if (map && features?.features.length) showBounds(map, bbox(features), 0);
  }, [map, features]);

  const isDrawing = useIsDrawing(map, features, CLUSTERS);
  const isPoint = features?.features[0]?.geometry?.type === "Point";
  const tiles = useMemo(
    () => (tilesUrl ? { url: tilesUrl, filter: null } : null),
    [tilesUrl],
  );
  const areaOutline = (shownMap: Map | null) =>
    entry.kind === "training" && (
      <AreaOutline map={shownMap} area={entry.geometry} />
    );
  return (
    <figure className={FRAME}>
      <ResultMap
        map={map}
        mapContainerRef={mapContainerRef}
        predictions={features}
        predictionBBox={bounds}
        outputType={TryFairMapOutputType.POLYGON}
        classStyle={classStyle}
        tiles={tiles}
        swipe={{
          preImageryUrl: entry.beforeImageryUrl,
          labels: swipeLabels,
          labelInset: LABEL_INSET,
          underlay: areaOutline,
        }}
        legendItems={
          entry.kind === "training"
            ? [
                ...shares.map(({ label, color, count }) => ({
                  label: `${label} (${count.toLocaleString()})`,
                  fillColor: color,
                  fillOpacity: isPoint ? 1 : 0.3,
                  shape: isPoint ? ("circle" as const) : ("square" as const),
                })),
                ...(entry.geometry
                  ? [
                      {
                        label: "Dataset area",
                        fillColor: AOI_OUTLINE_PAINT["line-color"],
                        fillOpacity: 0,
                      },
                    ]
                  : []),
              ]
            : tiles
              ? tileLegendItems(classStyle)
              : undefined
        }
        controls={
          <>
            <FitToBounds
              map={map}
              bounds={null}
              onClick={() => {
                const shown = features?.features.length
                  ? bbox(features)
                  : bounds;
                if (map && shown) showBounds(map, shown, 300);
              }}
              tooltipContent={`Show the whole ${kindNoun(entry.kind, 1)}`}
              placement={ToolTipPlacement.RIGHT}
              rounded={false}
              BoundsIcon={<LocateGridIcon className="size-5" />}
              buttonClassName="size-8 p-1.5 flex items-center justify-center border-0 border-b border-[#E4E4E4] text-dark"
            />
            <FullScreenButton />
          </>
        }
        imagery={
          <>
            <ImageryLayer map={map} url={entry.imageryUrl} />
            {areaOutline(map)}
          </>
        }
      >
        {!entry.beforeImageryUrl && (
          <FeatureClusters
            map={map}
            features={features}
            classStyle={classStyle}
            bounds={bounds}
          />
        )}
      </ResultMap>
      {(isLoading || isDrawing) && <MapSkeleton />}
    </figure>
  );
};

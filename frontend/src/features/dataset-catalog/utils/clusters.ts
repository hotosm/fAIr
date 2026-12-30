import type {
  ExpressionSpecification,
  GeoJSONSource,
  LayerSpecification,
  Map,
  MapGeoJSONFeature,
} from "maplibre-gl";
import { featureCentroid } from "@/features/try-fair/utils/helpers";

export const CLUSTER_OPACITY = 0.85;
const CLUSTER_COLOR = "#d63f40";

/** Circles with their counts and dots for lone points, for a GeoJSON source that has `cluster` on. */
export const clusterLayers = (
  id: string,
  source: string,
  color: string | ExpressionSpecification = CLUSTER_COLOR,
): LayerSpecification[] => [
  {
    id,
    type: "circle",
    source,
    filter: ["has", "point_count"],
    paint: {
      "circle-color": color,
      "circle-opacity": CLUSTER_OPACITY,
      "circle-radius": ["step", ["get", "point_count"], 15, 10, 20, 50, 26],
    },
  },
  {
    id: `${id}-count`,
    type: "symbol",
    source,
    filter: ["has", "point_count"],
    layout: {
      "text-field": ["get", "point_count_abbreviated"],
      "text-font": ["Noto Sans Regular"],
      "text-size": 14,
    },
    paint: { "text-color": "#ffffff" },
  },
  {
    id: `${id}-point`,
    type: "circle",
    source,
    filter: ["!", ["has", "point_count"]],
    paint: {
      "circle-color": color,
      "circle-opacity": CLUSTER_OPACITY,
      "circle-radius": 8,
      "circle-stroke-color": "#ffffff",
      "circle-stroke-width": 1.5,
    },
  },
];

/** One point per feature to cluster. */
export const clusterPoints = (
  features: GeoJSON.FeatureCollection,
): GeoJSON.FeatureCollection<GeoJSON.Point> => ({
  type: "FeatureCollection",
  features: features.features.flatMap((feature) => {
    const coordinates = feature.geometry && featureCentroid(feature);
    return coordinates
      ? [
          {
            type: "Feature" as const,
            geometry: { type: "Point" as const, coordinates },
            properties: {},
          },
        ]
      : [];
  }),
});

export const zoomToCluster = async (
  map: Map,
  { source, properties, geometry }: MapGeoJSONFeature,
): Promise<void> => {
  const clusters = map.getSource<GeoJSONSource>(source)!;
  const zoom = await clusters.getClusterExpansionZoom(properties.cluster_id);
  if (!map.getStyle() || map.getSource(source) !== clusters) return;
  map.easeTo({
    center: (geometry as GeoJSON.Point).coordinates as [number, number],
    zoom: Math.min(zoom, 18),
    duration: 300,
  });
};

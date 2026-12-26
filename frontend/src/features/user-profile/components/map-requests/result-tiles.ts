import { skipToken, useQuery } from "@tanstack/react-query";
import { PMTiles } from "pmtiles";
import type { LegendItem } from "@/features/start-mapping/components/map/legend-control";
import {
  DEFAULT_PREDICTION_COLOR,
  type PredictionClassStyle,
} from "@/features/try-fair/utils/prediction-classes";
import type { TOfflinePrediction } from "@/types";

/** Above this many features a result is drawn from its PMTiles, as its GeoJSON is too large for the browser. */
export const LARGE_RESULT_FEATURES = 20_000;

/** The result's PMTiles when it is too large to load as GeoJSON, else undefined. */
export const largeResultTilesUrl = (
  prediction: Pick<TOfflinePrediction, "feature_count" | "assets"> | undefined,
): string | undefined =>
  (prediction?.feature_count ?? 0) > LARGE_RESULT_FEATURES
    ? (prediction?.assets?.pmtiles ?? undefined)
    : undefined;

/** Legend rows for a result drawn from tiles, which can't count features per class. */
export const tileLegendItems = (
  classStyle: PredictionClassStyle | null,
): LegendItem[] =>
  classStyle?.colored
    ? classStyle.classes
        .filter(({ nodata }) => !nodata)
        .map(({ label, color }) => ({
          label,
          fillColor: color,
          fillOpacity: 0.3,
        }))
    : [
        {
          label: "Features detected",
          fillColor: DEFAULT_PREDICTION_COLOR,
          fillOpacity: 0.3,
        },
      ];

/** The feature attributes a result's tiles hold, read from the PMTiles header without loading any feature. */
export const useResultTileFields = (tilesUrl: string | undefined) =>
  useQuery({
    queryKey: ["pmtiles-fields", tilesUrl],
    queryFn: tilesUrl
      ? async () => {
          const metadata = (await new PMTiles(tilesUrl).getMetadata()) as {
            vector_layers?: { fields?: Record<string, string> }[];
          };
          return (metadata.vector_layers ?? []).flatMap((layer) =>
            Object.keys(layer.fields ?? {}),
          );
        }
      : skipToken,
    staleTime: Infinity,
  });

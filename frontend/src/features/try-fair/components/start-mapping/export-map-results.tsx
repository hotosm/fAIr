import { TryFairMapOutputType } from "@/enums";
import {
  buildChoropleth,
  toPointCollection,
} from "@/features/try-fair/utils/helpers";

export const getDownloadData = (
  predictions: GeoJSON.FeatureCollection,
  outputType: TryFairMapOutputType,
  predictionBBox: [number, number, number, number] | null,
  predictionGridZoom: number | null,
): GeoJSON.FeatureCollection => {
  if (outputType === TryFairMapOutputType.POINTS) {
    return toPointCollection(predictions);
  }
  if (outputType === TryFairMapOutputType.CLUSTER && predictionBBox) {
    return buildChoropleth(
      predictions,
      predictionBBox,
      predictionGridZoom ?? undefined,
    );
  }
  return predictions;
};

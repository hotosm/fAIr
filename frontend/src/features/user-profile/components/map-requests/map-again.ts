import { APPLICATION_ROUTES } from "@/constants/routes";
import { ModelType, TryFairMapOutputType } from "@/enums";
import { imageryItemKeyFromUrl } from "@/features/try-fair/hooks/use-model-input-memory";
import { getResolutionForZoom } from "@/features/try-fair/utils/common";
import type { BBOX, TOfflinePrediction } from "@/types";

/** A Start Mapping link set up like this map request, centred on its area; GeoJSON inputs fall back to Start Mapping's default source. */
export const mapAgainLink = (
  prediction: TOfflinePrediction,
  bounds: BBOX | null,
  output: TryFairMapOutputType,
): string => {
  const { confidence_threshold, ...settings } = prediction.params ?? {};
  const imageUri = prediction.image_uri ?? "";
  const values: Record<string, string | undefined> = {
    model: prediction.local_model_stac_id,
    feature: prediction.category,
    mode: ModelType.IMAGERY,
    mappingMode: "advanced",
    output,
    resolution: String(getResolutionForZoom(prediction.zoom)),
    confidence:
      typeof confidence_threshold === "number"
        ? String(confidence_threshold)
        : undefined,
    imagery: imageUri || undefined,
    oamItem: imageryItemKeyFromUrl(imageUri) ?? undefined,
    inputImagery: prediction.imagery
      ? JSON.stringify(prediction.imagery)
      : undefined,
    params: JSON.stringify(
      Object.fromEntries(
        Object.entries(settings).filter(
          ([key, value]) =>
            value !== undefined && !key.endsWith("_geojson_uri"),
        ),
      ),
    ),
    area: bounds
      ? `${((bounds[0] + bounds[2]) / 2).toFixed(6)},${((bounds[1] + bounds[3]) / 2).toFixed(6)}`
      : undefined,
  };
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) {
    if (value !== undefined) search.set(key, value);
  }
  return `${APPLICATION_ROUTES.TRY_FAIR}?${search}`;
};

import type { Map } from "maplibre-gl";
import { useEffect, useState } from "react";
import {
  POINT_SOURCE_ID,
  SOURCE_ID,
} from "@/features/try-fair/components/map/try-fair-prediction-results";

/** Whether the map is still working on its first features. Call it in a parent of the layers. */
export const useIsDrawing = (
  map: Map | null,
  features: GeoJSON.FeatureCollection | null,
  extraSourceId?: string,
): boolean => {
  const [isDrawn, setIsDrawn] = useState(false);
  const hasFeatures = !!features?.features.length;
  useEffect(() => {
    if (!map || !hasFeatures) return;
    const subscription = map.on("sourcedata", () => {
      const isLoaded = [SOURCE_ID, POINT_SOURCE_ID, extraSourceId].every(
        (id) => !id || !map.getSource(id) || map.isSourceLoaded(id),
      );
      if (!isLoaded) return;
      subscription.unsubscribe();
      setIsDrawn(true);
    });
    return () => subscription.unsubscribe();
  }, [map, hasFeatures, extraSourceId]);
  return hasFeatures && !isDrawn;
};

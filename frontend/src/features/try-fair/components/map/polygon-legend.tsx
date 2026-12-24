import type { ComponentProps } from "react";
import { Legend } from "@/features/start-mapping/components";
import type { LegendItem } from "@/features/start-mapping/components/map/legend-control";
import {
  buildClassLegendItems,
  DEFAULT_PREDICTION_COLOR,
  PredictionClassStyle,
} from "@/features/try-fair/utils/prediction-classes";

type Props = {
  predictions: GeoJSON.FeatureCollection | null;
  classStyle?: PredictionClassStyle | null;
  position?: ComponentProps<typeof Legend>["position"];
};

const FILL_OPACITY = 0.3;

export const polygonLegendItems = (
  predictions: GeoJSON.FeatureCollection,
  classStyle?: PredictionClassStyle | null,
): LegendItem[] => {
  const totalCount = predictions.features.length;
  return classStyle?.colored && totalCount > 0
    ? buildClassLegendItems(classStyle, predictions, "square", FILL_OPACITY)
    : [
        {
          label: `${totalCount.toLocaleString()} feature${totalCount === 1 ? "" : "s"} detected`,
          fillColor: DEFAULT_PREDICTION_COLOR,
          fillOpacity: FILL_OPACITY,
        },
      ];
};

export const TryFairPolygonLegend = ({
  predictions,
  classStyle,
  position = "bottom-right",
}: Props) => {
  if (!predictions) return null;
  const items = polygonLegendItems(predictions, classStyle);
  if (!items.length) return null;

  return <Legend position={position} title="Legend" items={items} compact />;
};

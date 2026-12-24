import type { ComponentProps } from "react";
import { Legend } from "@/features/start-mapping/components";
import { LegendItem } from "@/features/start-mapping/components/map/legend-control";
import {
  buildClassLegendItems,
  PredictionClassStyle,
} from "@/features/try-fair/utils/prediction-classes";

type Props = {
  predictions: GeoJSON.FeatureCollection | null;
  classStyle?: PredictionClassStyle | null;
  position?: ComponentProps<typeof Legend>["position"];
};

const POINT_COLOR = "#A147D8";

export const pointLegendItems = (
  predictions: GeoJSON.FeatureCollection,
  classStyle?: PredictionClassStyle | null,
): LegendItem[] => {
  const totalCount = predictions.features.length;
  return classStyle?.colored && totalCount > 0
    ? buildClassLegendItems(classStyle, predictions, "circle", 1)
    : [
        {
          label: `${totalCount.toLocaleString()} feature${totalCount === 1 ? "" : "s"} detected`,
          fillColor: POINT_COLOR,
          fillOpacity: 1,
          shape: "circle",
        },
      ];
};

export const TryFairPointsLegend = ({
  predictions,
  classStyle,
  position = "bottom-right",
}: Props) => {
  if (!predictions) return null;
  const items = pointLegendItems(predictions, classStyle);
  if (!items.length) return null;

  return <Legend position={position} title="Legend" items={items} compact />;
};

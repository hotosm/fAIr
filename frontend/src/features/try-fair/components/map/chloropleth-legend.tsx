import type { ComponentProps } from "react";
import { Legend } from "@/features/start-mapping/components";
import { LegendItem } from "@/features/start-mapping/components/map/legend-control";
import { ChoroplethBucket } from "@/features/try-fair/utils/helpers";

type Props = {
  buckets: ChoroplethBucket[] | null;
  title?: string;
  fillOpacity?: number;
  position?: ComponentProps<typeof Legend>["position"];
};

export const TryFairChoroplethLegend = ({
  buckets,
  title = "Legend",
  fillOpacity = 0.75,
  position = "bottom-right",
}: Props) => {
  if (!buckets || buckets.length === 0) return null;

  const items: LegendItem[] = buckets.map((item) => ({
    label: item.label,
    fillColor: item.color,
    fillOpacity,
  }));

  return (
    <Legend
      position={position}
      title={title}
      subtitle="Features per cell"
      items={items}
      compact
    />
  );
};

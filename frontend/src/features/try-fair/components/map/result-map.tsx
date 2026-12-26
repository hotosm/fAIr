import type { ComponentProps, ReactNode } from "react";
import { MapButtons, MapComponent } from "@/components/map";
import { TryFairMapOutputType } from "@/enums";
import { Legend } from "@/features/start-mapping/components";
import type { LegendItem } from "@/features/start-mapping/components/map/legend-control";
import { TryFairPointsLegend } from "@/features/try-fair/components/map/points-legend";
import { TryFairPolygonLegend } from "@/features/try-fair/components/map/polygon-legend";
import { TryFairPredictionsLayer } from "@/features/try-fair/components/map/try-fair-prediction-results";
import { TryFairSwipe } from "@/features/try-fair/components/map/try-fair-swipe";
import useScreenSize from "@/hooks/use-screen-size";

type LayerProps = ComponentProps<typeof TryFairPredictionsLayer>;

type ResultMapProps = LayerProps &
  Pick<
    ComponentProps<typeof MapComponent>,
    "mapContainerRef" | "tileServiceURL" | "onTileServiceFitToBounds"
  > & {
    swipe: Omit<ComponentProps<typeof TryFairSwipe>, keyof LayerProps>;
    /** Replaces the rows counted from the features. */
    legendItems?: LegendItem[];
    /** Buttons joined under the zoom buttons. */
    controls?: ReactNode;
    /** A control in its own group under the zoom buttons. */
    layers?: ReactNode;
    /** Drawn under the features. */
    imagery?: ReactNode;
    /** Drawn over the features. */
    children?: ReactNode;
  };

/** Finished features over their imagery, shared by the map request result and dataset pages. */
export const ResultMap = ({
  mapContainerRef,
  tileServiceURL,
  onTileServiceFitToBounds,
  swipe,
  legendItems,
  controls,
  layers,
  imagery,
  children,
  ...layer
}: ResultMapProps) => {
  const { isSmallViewport } = useScreenSize();
  const { map, predictions, classStyle, outputType } = layer;

  const legend = legendItems ? (
    legendItems.length > 0 && (
      <Legend title="Legend" items={legendItems} compact />
    )
  ) : outputType === TryFairMapOutputType.POINTS ? (
    <TryFairPointsLegend predictions={predictions} classStyle={classStyle} />
  ) : outputType === TryFairMapOutputType.POLYGON ? (
    <TryFairPolygonLegend predictions={predictions} classStyle={classStyle} />
  ) : null;

  return (
    <MapComponent
      zoomControls={false}
      tileServiceURL={tileServiceURL}
      onTileServiceFitToBounds={onTileServiceFitToBounds}
      mapContainerRef={mapContainerRef}
      map={map}
    >
      {map && (
        <MapButtons map={map} below={layers}>
          {controls}
        </MapButtons>
      )}
      {imagery}
      <TryFairSwipe {...layer} {...swipe} />
      <TryFairPredictionsLayer {...layer} />
      {children}
      {/* A child added before MapLibre's canvas would push the before image under the map. */}
      {map && !isSmallViewport && legend}
    </MapComponent>
  );
};

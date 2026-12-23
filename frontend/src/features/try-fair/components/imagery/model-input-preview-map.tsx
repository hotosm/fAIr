import { useCallback, useEffect } from "react";
import { MapComponent } from "@/components/map";
import { TryFairMapOutputType } from "@/enums";
import { TryFairGridLines } from "@/features/try-fair/components/map/draggable-grid";
import {
  ALL_LAYER_IDS,
  TryFairPredictionsLayer,
} from "@/features/try-fair/components/map/try-fair-prediction-results";
import { useGridScreenGeometry } from "@/features/try-fair/hooks/use-grid-screen-geometry";
import { useImageryModalMap } from "@/features/try-fair/hooks/use-imagery-modal-map";
import {
  AOI_FILL_PAINT,
  AOI_OUTLINE_PAINT,
} from "@/features/try-fair/hooks/use-map-large-area";
import type { TileAnchor } from "@/features/try-fair/utils/tile-math";
import type { BBOX, Feature } from "@/types";

export type PreviewArea = { grid: TileAnchor } | { aoi: Feature };

const AOI_SOURCE = "model-input-aoi";
const AOI_FILL_LAYER = "model-input-aoi-fill";
const AOI_OUTLINE_LAYER = "model-input-aoi-outline";

export const ModelInputPreviewMap = ({
  imageryUrl,
  bbox,
  area,
  features,
  isPoints,
  label,
}: {
  imageryUrl?: string;
  bbox: BBOX | null;
  area?: PreviewArea;
  features: GeoJSON.FeatureCollection | null;
  isPoints: boolean;
  label: string;
}) => {
  const { map, mapContainerRef } = useImageryModalMap();
  const grid = useGridScreenGeometry({
    map,
    mapContainerRef,
    anchor: area && "grid" in area ? area.grid : null,
  });
  const aoi = area && "aoi" in area ? area.aoi : null;

  const fitToArea = useCallback(() => {
    if (!map || !bbox) return;
    map.fitBounds(bbox, { padding: 16, duration: 0 });
  }, [map, bbox]);

  useEffect(fitToArea, [fitToArea]);

  // Drawn under the features, as on the Request larger area map.
  useEffect(() => {
    if (!map || !aoi) return;
    const add = () => {
      if (map.getSource(AOI_SOURCE)) return;
      const before = map
        .getStyle()
        .layers.find(({ id }) => ALL_LAYER_IDS.includes(id))?.id;
      map.addSource(AOI_SOURCE, { type: "geojson", data: aoi });
      map.addLayer(
        {
          id: AOI_FILL_LAYER,
          type: "fill",
          source: AOI_SOURCE,
          paint: AOI_FILL_PAINT,
        },
        before,
      );
      map.addLayer(
        {
          id: AOI_OUTLINE_LAYER,
          type: "line",
          source: AOI_SOURCE,
          paint: AOI_OUTLINE_PAINT,
        },
        before,
      );
    };
    if (map.isStyleLoaded()) add();
    else map.once("idle", add);
    return () => {
      map.off("idle", add);
      if (!map.getStyle()) return;
      if (map.getLayer(AOI_OUTLINE_LAYER)) map.removeLayer(AOI_OUTLINE_LAYER);
      if (map.getLayer(AOI_FILL_LAYER)) map.removeLayer(AOI_FILL_LAYER);
      if (map.getSource(AOI_SOURCE)) map.removeSource(AOI_SOURCE);
    };
  }, [map, aoi]);

  return (
    <div className="relative h-full min-h-[280px] w-full overflow-hidden md:min-h-0 rounded-lg border border-gray-border">
      <MapComponent
        map={map}
        mapContainerRef={mapContainerRef}
        zoomControls={false}
        hasTileServiceLayer
        tileServiceURL={imageryUrl}
        onTileServiceFitToBounds={fitToArea}
      >
        <TryFairPredictionsLayer
          map={map}
          predictions={features}
          predictionBBox={bbox}
          outputType={
            isPoints
              ? TryFairMapOutputType.POINTS
              : TryFairMapOutputType.POLYGON
          }
        />
      </MapComponent>
      {grid && (
        <svg className="pointer-events-none absolute inset-0 h-full w-full overflow-visible">
          <TryFairGridLines
            verticalLines={grid.verticalLines}
            horizontalLines={grid.horizontalLines}
          />
        </svg>
      )}
      <span className="absolute left-3 top-3 z-10 rounded-md bg-dark px-2.5 py-1.5 text-xs font-semibold text-white">
        {label}
      </span>
    </div>
  );
};

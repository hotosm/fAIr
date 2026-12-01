import { useEffect } from "react";
import bbox from "@turf/bbox";
import { useModalMap } from "@/features/try-fair/hooks/use-modal-map";
import type { BaseModelStacItem } from "@/features/try-fair/api/stac";

const AREA_SOURCE_ID = "model-training-area";

const formatMetric = (value: number | string) =>
  typeof value === "number" ? value.toFixed(3) : value;

export const getModelMetrics = (item: BaseModelStacItem) => {
  const values = item.properties["fair:metrics"] ?? {};
  return (item.properties["fair:metrics_spec"] ?? [])
    .filter(({ key }) => values[key] !== undefined)
    .map(({ key, name, description }) => ({
      key,
      name,
      description,
      value: formatMetric(values[key]),
    }));
};

const trainingAreaBounds = (item: BaseModelStacItem) =>
  item.geometry ? bbox(item.geometry) : null;

export const hasTrainingArea = (item: BaseModelStacItem) => {
  const bounds = trainingAreaBounds(item);
  return !!bounds && bounds[2] - bounds[0] < 180;
};

export const TrainingAreaMap = ({ item }: { item: BaseModelStacItem }) => {
  const { mapContainerRef, map } = useModalMap();

  useEffect(() => {
    const bounds = trainingAreaBounds(item);
    if (!map || !item.geometry || !bounds) return;
    const [west, south, east, north] = bounds;
    if (!map.getSource(AREA_SOURCE_ID)) {
      map.addSource(AREA_SOURCE_ID, {
        type: "geojson",
        data: { type: "Feature", geometry: item.geometry, properties: {} },
      });
      map.addLayer({
        id: `${AREA_SOURCE_ID}-fill`,
        type: "fill",
        source: AREA_SOURCE_ID,
        paint: { "fill-color": "#D73F3F", "fill-opacity": 0.15 },
      });
      map.addLayer({
        id: `${AREA_SOURCE_ID}-line`,
        type: "line",
        source: AREA_SOURCE_ID,
        paint: { "line-color": "#D73F3F", "line-width": 2 },
      });
    }
    map.resize();
    map.fitBounds(
      [
        [west, south],
        [east, north],
      ],
      { padding: 24, duration: 0 },
    );
  }, [map, item]);

  return (
    <figure className="flex flex-col gap-1">
      <div className="pointer-events-none h-48 w-full overflow-hidden rounded-lg border border-gray-border">
        <div ref={mapContainerRef} className="h-full w-full" />
      </div>
      <figcaption className="text-right text-xs text-grey">
        ©{" "}
        <a
          href="https://www.openstreetmap.org/copyright"
          target="_blank"
          rel="noreferrer"
          className="underline hover:text-primary"
        >
          OpenStreetMap
        </a>{" "}
        contributors
      </figcaption>
    </figure>
  );
};

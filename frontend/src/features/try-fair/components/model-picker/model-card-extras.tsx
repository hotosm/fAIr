import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import bbox from "@turf/bbox";
import type { ExpressionSpecification } from "maplibre-gl";
import { useModalMap } from "@/features/try-fair/hooks/use-modal-map";
import {
  fetchSplitAreas,
  type BaseModelStacItem,
} from "@/features/try-fair/api/stac";

const AREA_SOURCE_ID = "model-training-area";
const AREA_COLOR = "#D73F3F";

export const SPLIT_COLORS = {
  train: "#D73F3F",
  validate: "#2B6CB0",
  test: "#6B46C1",
} as const;

const SPLIT_LABELS = {
  train: "Train",
  validate: "Validation",
  test: "Test",
} as const;

const SCALES: [number, string][] = [
  [1e12, "T"],
  [1e9, "G"],
  [1e6, "M"],
  [1e3, "k"],
];

/** A large count with an SI prefix, such as 233656732964 FLOPs as "233.7 GFLOPs". */
export const formatScaled = (value: number | undefined, unit = "") => {
  if (value == null) return null;
  const [scale, prefix] = SCALES.find(
    ([size]) => Number((value / size).toFixed(1)) >= 1,
  ) ?? [1, ""];
  const number = scale === 1 ? String(value) : (value / scale).toFixed(1);
  return `${number} ${prefix}${unit}`.trim();
};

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

/** The `ml-aoi:split` values present in a `splits` asset, in train, validate, test order. */
export const presentSplits = (areas?: GeoJSON.FeatureCollection) =>
  (Object.keys(SPLIT_COLORS) as (keyof typeof SPLIT_COLORS)[]).filter((split) =>
    areas?.features.some(
      (feature) => feature.properties?.["ml-aoi:split"] === split,
    ),
  );

export const TrainingAreaMap = ({ item }: { item: BaseModelStacItem }) => {
  const { mapContainerRef, map } = useModalMap();
  const splitsHref = item.assets.splits?.href;
  const { data: splitAreas, isError: splitAreasFailed } = useQuery({
    queryKey: ["model-split-areas", splitsHref],
    queryFn: ({ signal }) => fetchSplitAreas(splitsHref!, signal),
    enabled: !!splitsHref,
    staleTime: Infinity,
    retry: false,
  });

  useEffect(() => {
    const bounds = trainingAreaBounds(item);
    if (!map || !item.geometry || !bounds) return;
    if (splitsHref && !splitAreas && !splitAreasFailed) return;
    const [west, south, east, north] = bounds;
    if (!map.getSource(AREA_SOURCE_ID)) {
      const splitColor: ExpressionSpecification = [
        "match",
        ["get", "ml-aoi:split"],
        "train",
        SPLIT_COLORS.train,
        "validate",
        SPLIT_COLORS.validate,
        "test",
        SPLIT_COLORS.test,
        AREA_COLOR,
      ];
      const color = splitAreas ? splitColor : AREA_COLOR;
      map.addSource(AREA_SOURCE_ID, {
        type: "geojson",
        data: splitAreas ?? {
          type: "Feature",
          geometry: item.geometry,
          properties: {},
        },
      });
      map.addLayer({
        id: `${AREA_SOURCE_ID}-fill`,
        type: "fill",
        source: AREA_SOURCE_ID,
        paint: { "fill-color": color, "fill-opacity": 0.25 },
      });
      map.addLayer({
        id: `${AREA_SOURCE_ID}-line`,
        type: "line",
        source: AREA_SOURCE_ID,
        paint: { "line-color": color, "line-width": 2 },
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
  }, [map, item, splitsHref, splitAreas, splitAreasFailed]);

  return (
    <div className="flex flex-col gap-2">
      <h4 className="text-xs text-grey">
        {splitAreas ? "Data splits" : "Training area"}
      </h4>
      <figure className="flex flex-col gap-1">
        <div className="pointer-events-none h-48 w-full overflow-hidden rounded-lg border border-gray-border">
          <div ref={mapContainerRef} className="h-full w-full" />
        </div>
        <figcaption className="flex flex-wrap items-center justify-between gap-2 text-xs text-grey">
          {splitAreas ? (
            <ul className="flex gap-3" aria-label="Data splits">
              {presentSplits(splitAreas).map((split) => (
                <li key={split} className="flex items-center gap-1">
                  <span
                    className="inline-block size-2.5 rounded-sm"
                    style={{ backgroundColor: SPLIT_COLORS[split] }}
                    aria-hidden="true"
                  />
                  {SPLIT_LABELS[split]}
                </li>
              ))}
            </ul>
          ) : (
            <span />
          )}
          <span>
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
          </span>
        </figcaption>
      </figure>
    </div>
  );
};

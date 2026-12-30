import { useCallback, useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import bbox from "@turf/bbox";
import type { ExpressionSpecification } from "maplibre-gl";
import { FitToBounds } from "@/components/map/controls";
import { ExternalLinkIcon } from "@/components/ui/icons";
import { APPLICATION_ROUTES } from "@/constants";
import { ZoomButton } from "@/components/map/controls/zoom-control";
import { MapZoomInIcon, MapZoomOutIcon } from "@/components/ui/icons/map-zoom";
import { FullScreenButton } from "@/features/dataset-catalog/components/full-screen-button";
import { Legend } from "@/features/start-mapping/components";
import {
  clusterLayers,
  zoomToCluster,
} from "@/features/dataset-catalog/utils/clusters";
import { useModalMap } from "@/features/try-fair/hooks/use-modal-map";
import { API_ENDPOINTS, apiClient } from "@/services";
import type { BBOX } from "@/types";
import {
  fetchSourceImagery,
  fetchSplitAreas,
  fetchStacAssets,
  fetchTrainingMetrics,
  type BaseModelStacItem,
} from "@/features/try-fair/api/stac";

const AREA_SOURCE_ID = "model-training-area";
const MARKER_SOURCE_ID = "model-training-area-markers";
const MARKER_MAX_ZOOM = 6;
const AREA_COLOR = "#D73F3F";

export const SPLIT_COLORS = {
  train: "#D73F3F",
  validate: "#2B6CB0",
  test: "#E69F00",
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

/** A setting value to two significant digits, such as 0.9626 as "0.96"; whole numbers print as they are. */
export const formatSetting = (value: number | string | boolean) =>
  typeof value === "number" && !Number.isInteger(value)
    ? String(Number(value.toPrecision(2)))
    : String(value);

export const formatDuration = (seconds: number) => {
  if (seconds < 90) return `${Math.round(seconds)} s`;
  const minutes = Math.round(seconds / 60);
  return minutes < 90
    ? `${minutes} min`
    : `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
};

/** Sample counts per `ml-aoi:split` value from the run's `fair:split` summary. */
export const splitCounts = (
  item: BaseModelStacItem,
): Partial<Record<keyof typeof SPLIT_COLORS, number>> => {
  const split = item.properties["fair:split"];
  return {
    train: split?.train_count,
    validate: split?.val_count,
    test: split?.test_count,
  };
};

/** The split the accuracy comes from: test when the run held one out, otherwise validation. */
export const accuracyScope = (item: BaseModelStacItem) => {
  const { validate, test } = splitCounts(item);
  if (test) return `Test split (${test.toLocaleString("en")})`;
  if (validate) return `Validation split (${validate.toLocaleString("en")})`;
  return null;
};

export const describeInputs = (item: BaseModelStacItem) => {
  const inputs = item.properties["mlm:input"] ?? [];
  if (inputs.length === 0) return null;
  const bands = inputs[0].bands?.length;
  const names = inputs.map(({ name }) => name).join(", ");
  return bands ? `${names}, ${bands} bands` : names;
};

export const getTrainingSettings = (item: BaseModelStacItem) => {
  const specs = item.properties["fair:hyperparameters_spec"] ?? [];
  return Object.entries(item.properties["mlm:hyperparameters"] ?? {})
    .filter(([key]) => key.startsWith("training."))
    .map(([key, value]) => {
      const name = key.replace("training.", "");
      return {
        key: name,
        value: String(value),
        description: specs.find((spec) => spec.key === name)?.description,
      };
    });
};

const formatMetric = (value: number | string) =>
  typeof value === "number" ? value.toFixed(3) : value;

const formatChange = (value: number | string, base?: number | string) => {
  if (typeof value !== "number" || typeof base !== "number") return null;
  const change = Number(
    (Number(value.toFixed(3)) - Number(base.toFixed(3))).toFixed(3),
  );
  if (change === 0) return "0.000";
  return `${change > 0 ? "+" : "\u2212"}${Math.abs(change).toFixed(3)}`;
};

export const getModelMetrics = (item: BaseModelStacItem) => {
  const values = item.properties["fair:metrics"] ?? {};
  const baseline = item.properties["fair:baseline_metrics"] ?? {};
  return (item.properties["fair:metrics_spec"] ?? [])
    .filter(({ key }) => values[key] !== undefined)
    .map(({ key, name, description }) => ({
      key,
      name,
      description,
      value: formatMetric(values[key]),
      change: formatChange(values[key], baseline[key]),
    }));
};

const trainingAreaBounds = (item: BaseModelStacItem) =>
  item.geometry ? bbox(item.geometry) : null;

export const hasTrainingArea = (item: BaseModelStacItem) => {
  const bounds = trainingAreaBounds(item);
  return !!bounds && (bounds[2] - bounds[0] < 180 || !!item.assets?.splits);
};

/** One point per split area at its bounding-box centre, flagged 1 for its split, so clusters can keep the splits they hold. */
export const splitMarkers = (
  areas: GeoJSON.FeatureCollection,
): GeoJSON.FeatureCollection => ({
  type: "FeatureCollection",
  features: areas.features
    .filter((feature) => feature.geometry)
    .map((feature) => {
      const [west, south, east, north] = bbox(feature);
      const split = feature.properties?.["ml-aoi:split"];
      return {
        type: "Feature",
        properties: Object.fromEntries(
          Object.keys(SPLIT_COLORS).map((key) => [key, key === split ? 1 : 0]),
        ),
        geometry: {
          type: "Point",
          coordinates: [(west + east) / 2, (south + north) / 2],
        },
      };
    }),
});

/** The `ml-aoi:split` values present in a `splits` asset, in train, validate, test order. */
export const presentSplits = (areas?: GeoJSON.FeatureCollection) =>
  (Object.keys(SPLIT_COLORS) as (keyof typeof SPLIT_COLORS)[]).filter((split) =>
    areas?.features.some(
      (feature) => feature.properties?.["ml-aoi:split"] === split,
    ),
  );

/** A held-out area the model's scores were measured on, with the imagery its labels were traced on. */
export type EvaluationArea = {
  bounds: BBOX;
  imageryUrl: string;
};

/** The test area when the run held one out, otherwise the validation area. */
export const heldOutArea = (areas?: GeoJSON.FeatureCollection) =>
  (["test", "validate"] as const)
    .map((split) => ({
      split,
      feature: areas?.features.find(
        (feature) =>
          feature.geometry && feature.properties?.["ml-aoi:split"] === split,
      ),
    }))
    .find(({ feature }) => feature);

export const TrainingAreaMap = ({
  item,
  onGoToArea,
}: {
  item: BaseModelStacItem;
  onGoToArea?: (area: EvaluationArea) => void;
}) => {
  const { mapContainerRef, map } = useModalMap();
  const [isFullScreen, setIsFullScreen] = useState(false);
  const splitsHref = item.assets.splits?.href;
  const { data: splitAreas, isError: splitAreasFailed } = useQuery({
    queryKey: ["model-split-areas", splitsHref],
    queryFn: ({ signal }) => fetchSplitAreas(splitsHref!, signal),
    enabled: !!splitsHref,
    staleTime: Infinity,
    retry: false,
  });
  const heldOut = heldOutArea(splitAreas);
  const { data: datasetRowId, isLoading: datasetRowLoading } = useDatasetRowId(
    datasetLink(item),
    true,
  );
  const hasSplitAreas = !!splitAreas?.features.some(
    (feature) => feature.geometry,
  );
  const areaBounds = useMemo(
    () =>
      hasSplitAreas && splitAreas ? bbox(splitAreas) : trainingAreaBounds(item),
    [hasSplitAreas, splitAreas, item],
  );
  const fitToArea = useCallback(() => {
    if (!map || !areaBounds) return;
    const [west, south, east, north] = areaBounds;
    map.fitBounds(
      [
        [west, south],
        [east, north],
      ],
      { padding: 24, duration: 0 },
    );
  }, [map, areaBounds]);
  const datasetHref = datasetLink(item)?.href;
  const { data: imageryUrl } = useQuery({
    queryKey: ["model-dataset-imagery", datasetHref],
    queryFn: ({ signal }) => fetchSourceImagery(datasetHref!, signal),
    enabled:
      !!onGoToArea &&
      !!heldOut &&
      !!datasetHref &&
      !datasetRowLoading &&
      datasetRowId == null,
    staleTime: Infinity,
    retry: false,
  });

  useEffect(() => {
    if (!map) return;
    map.dragRotate.disable();
    const update = () => {
      const fullScreen = !!document.fullscreenElement?.contains(
        map.getContainer(),
      );
      setIsFullScreen(fullScreen);
      if (fullScreen) {
        map.scrollZoom.enable();
        map.cooperativeGestures.disable();
      } else {
        map.scrollZoom.disable();
        map.cooperativeGestures.enable();
      }
    };
    update();
    document.addEventListener("fullscreenchange", update);
    return () => document.removeEventListener("fullscreenchange", update);
  }, [map]);

  useEffect(() => {
    const bounds = trainingAreaBounds(item);
    if (!map || !item.geometry || !bounds) return;
    if (splitsHref && !splitAreas && !splitAreasFailed) return;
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
        // Keeps sub-pixel split chips from being simplified away when the whole split extent is framed.
        tolerance: 0,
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
      if (splitAreas) {
        const count = (split: string): ExpressionSpecification => [
          "get",
          split,
        ];
        map.addSource(MARKER_SOURCE_ID, {
          type: "geojson",
          data: splitMarkers(splitAreas),
          cluster: true,
          clusterRadius: 20,
          clusterMaxZoom: MARKER_MAX_ZOOM - 1,
          clusterProperties: Object.fromEntries(
            Object.keys(SPLIT_COLORS).map((split) => [
              split,
              ["+", count(split)],
            ]),
          ),
        });
        clusterLayers(MARKER_SOURCE_ID, MARKER_SOURCE_ID, [
          "case",
          [
            "all",
            [">=", count("train"), count("validate")],
            [">=", count("train"), count("test")],
          ],
          SPLIT_COLORS.train,
          [">=", count("validate"), count("test")],
          SPLIT_COLORS.validate,
          SPLIT_COLORS.test,
        ]).forEach((layer) =>
          map.addLayer({ ...layer, maxzoom: MARKER_MAX_ZOOM }),
        );
        map.on("click", MARKER_SOURCE_ID, ({ features }) => {
          if (features) void zoomToCluster(map, features[0]);
        });
      }
    }
    map.resize();
    fitToArea();
  }, [map, item, splitsHref, splitAreas, splitAreasFailed, fitToArea]);

  const bounds = trainingAreaBounds(item);
  if (splitAreasFailed && bounds && bounds[2] - bounds[0] >= 180) return null;

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <h4 className="text-xs text-grey">
          {splitsHref && !splitAreasFailed ? "Data splits" : "Dataset extent"}
        </h4>
        {datasetRowId != null ? (
          <a
            href={`${APPLICATION_ROUTES.DATASETS}/${datasetRowId}`}
            target="_blank"
            rel="noreferrer"
            className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded text-xs font-medium text-primary hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            View dataset
            <ExternalLinkIcon aria-hidden className="size-3" />
          </a>
        ) : (
          !datasetRowLoading &&
          onGoToArea &&
          heldOut?.feature &&
          imageryUrl && (
            <button
              type="button"
              onClick={() =>
                onGoToArea({
                  bounds: bbox(heldOut.feature!) as BBOX,
                  imageryUrl,
                })
              }
              className="-my-1 shrink-0 rounded px-1 py-1 text-xs text-grey [@media(hover:hover)]:hover:text-dark [@media(hover:hover)]:hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            >
              Open in Map
            </button>
          )
        )}
      </div>
      <figure className="flex flex-col gap-1 [&:fullscreen]:bg-white [&:fullscreen]:p-4">
        <div className="relative h-48 w-full overflow-hidden rounded-lg border border-gray-border [:fullscreen>&]:h-auto [:fullscreen>&]:flex-1">
          <div ref={mapContainerRef} className="h-full w-full" />
          {isFullScreen && splitAreas && (
            <div className="absolute bottom-2 right-2 z-10">
              <Legend
                position="static"
                title="Legend"
                items={presentSplits(splitAreas).map((split) => ({
                  label: `${SPLIT_LABELS[split]}${splitCounts(item)[split] != null ? ` (${splitCounts(item)[split]})` : ""}`,
                  fillColor: SPLIT_COLORS[split],
                  fillOpacity: 0.25,
                }))}
                compact
              />
            </div>
          )}
          {map && (
            <div className="absolute right-2 top-2 flex flex-col rounded-[4px] border border-gray-border bg-white shadow-sm md:border-0">
              <ZoomButton
                label="Zoom In"
                onClick={() => map.zoomIn()}
                disabled={false}
                icon={<MapZoomInIcon className="size-4" />}
                buttonClassName="size-8 p-1.5 flex items-center justify-center rounded-t-[4px] border-b border-gray-border"
              />
              <ZoomButton
                label="Zoom Out"
                onClick={() => map.zoomOut()}
                disabled={false}
                icon={<MapZoomOutIcon className="size-4" />}
                buttonClassName="size-8 p-1.5 flex items-center justify-center border-b border-gray-border"
              />
              <FitToBounds
                map={map}
                bounds={null}
                onClick={fitToArea}
                tooltipContent={
                  hasSplitAreas
                    ? "Show the data splits"
                    : "Show the dataset extent"
                }
                rounded={false}
                buttonClassName={`size-8 p-1.5 bg-white border-0 flex items-center justify-center text-dark ${document.fullscreenEnabled ? "border-b border-gray-border" : "rounded-b-[4px]"}`}
              />
              <FullScreenButton />
            </div>
          )}
        </div>
        <figcaption className="flex flex-wrap items-center justify-between gap-2 text-xs text-grey">
          {splitAreas && !isFullScreen ? (
            <ul className="flex gap-3" aria-label="Data splits">
              {presentSplits(splitAreas).map((split) => (
                <li key={split} className="flex items-center gap-1">
                  <span
                    className="inline-block size-2.5 rounded-sm"
                    style={{ backgroundColor: SPLIT_COLORS[split] }}
                    aria-hidden="true"
                  />
                  {SPLIT_LABELS[split]}
                  {splitCounts(item)[split] != null &&
                    ` (${splitCounts(item)[split]})`}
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
              className="underline"
            >
              OpenStreetMap
            </a>{" "}
            contributors, style{" "}
            <a
              href="https://www.hotosm.org"
              target="_blank"
              rel="noreferrer"
              className="underline"
            >
              HOT
            </a>
          </span>
          {splitAreas && (
            <p className="basis-full">
              Only the shaded areas are data splits. Other lines belong to the
              basemap.
            </p>
          )}
        </figcaption>
      </figure>
    </div>
  );
};

const CHART = { left: 46, right: 590, top: 10, bottom: 118 };

/** Chart coordinates for per-epoch losses, both series on one y-scale. */
export const lossChartPoints = (series: number[][]) => {
  const values = series.flat();
  const low = Math.min(...values);
  const span = Math.max(...values) - low || 1;
  const digits = Math.max(2, 1 - Math.floor(Math.log10(span / 2)));
  const epochs = Math.max(...series.map((losses) => losses.length));
  const x = (index: number) =>
    CHART.left + ((CHART.right - CHART.left) * index) / Math.max(epochs - 1, 1);
  const y = (value: number) =>
    CHART.bottom - ((CHART.bottom - CHART.top) * (value - low)) / span;
  return {
    digits,
    lines: series.map((losses) =>
      losses.map((loss, index) => `${x(index)},${y(loss)}`).join(" "),
    ),
    ticks: [low, low + span / 2, low + span].map((value) => ({
      label: value.toFixed(digits),
      y: y(value),
    })),
    epochs: Array.from({ length: epochs }, (_, index) => ({
      label: String(index + 1),
      x: x(index),
    })).filter((_, index) => index % Math.ceil(epochs / 10) === 0),
  };
};

export const LossChart = ({ href }: { href: string }) => {
  const { data, isError } = useQuery({
    queryKey: ["model-training-metrics", href],
    queryFn: ({ signal }) => fetchTrainingMetrics(href, signal),
    staleTime: Infinity,
    retry: false,
  });
  if (isError)
    return (
      <p className="text-xs text-grey">Loss history could not be loaded</p>
    );
  if (!data || data.train_loss.length < 2 || data.val_loss.length < 2)
    return null;
  const { digits, lines, ticks, epochs } = lossChartPoints([
    data.train_loss,
    data.val_loss,
  ]);
  return (
    <figure className="flex flex-col gap-1">
      <span className="text-xs text-grey">Loss</span>
      <svg
        viewBox="0 0 600 140"
        className="w-full"
        role="img"
        aria-label={`Train and validation loss over ${data.train_loss.length} epochs`}
      >
        {ticks.map(({ label, y }, index) => (
          <g key={index}>
            <line
              x1={CHART.left}
              x2={CHART.right}
              y1={y}
              y2={y}
              className="stroke-gray-border"
            />
            <text
              x={CHART.left - 10}
              y={y + 3}
              textAnchor="end"
              className="fill-grey text-[11px]"
            >
              {label}
            </text>
          </g>
        ))}
        {epochs.map(({ label, x }) => (
          <text
            key={label}
            x={x}
            y={136}
            textAnchor="middle"
            className="fill-grey text-[11px]"
          >
            {label}
          </text>
        ))}
        {lines.map((points, index) => (
          <g
            key={index}
            stroke={index === 0 ? SPLIT_COLORS.train : SPLIT_COLORS.validate}
          >
            <polyline points={points} fill="none" strokeWidth={1.8} />
            {epochs.length === data.train_loss.length &&
              points.split(" ").map((point) => {
                const [cx, cy] = point.split(",");
                return (
                  <circle
                    key={point}
                    cx={cx}
                    cy={cy}
                    r={3}
                    fill="currentColor"
                    className="text-gray-white"
                    strokeWidth={1.8}
                  />
                );
              })}
          </g>
        ))}
      </svg>
      <figcaption className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-grey">
        {(
          [
            ["Train loss", SPLIT_COLORS.train, data.train_loss],
            ["Validation loss", SPLIT_COLORS.validate, data.val_loss],
          ] as const
        ).map(([label, color, losses]) => (
          <span key={label} className="flex items-center gap-1">
            <span
              className="inline-block size-2.5 rounded-sm"
              style={{ backgroundColor: color }}
              aria-hidden="true"
            />
            {label}
            <span className="tabular-nums text-dark">
              {losses[losses.length - 1].toFixed(digits)}
            </span>
          </span>
        ))}
        <span className="ml-auto">Epoch</span>
      </figcaption>
    </figure>
  );
};

/** The `derived_from` link to the dataset a local model trained on. */
export const datasetLink = (item: BaseModelStacItem) =>
  item.links?.find(
    ({ rel, href }) =>
      rel === "derived_from" && href.includes("/collections/datasets/"),
  );

const useDatasetRowId = (
  link: ReturnType<typeof datasetLink>,
  enabled: boolean,
) => {
  const stacId = link?.href.split("/").pop();
  return useQuery({
    queryKey: ["model-dataset-row", stacId],
    queryFn: async ({ signal }) => {
      const { data } = await apiClient.get<{
        results: { id: number; stac_id: string }[];
      }>(API_ENDPOINTS.GET_TRAINING_DATASETS_V2, {
        params: { search: stacId },
        signal,
      });
      return (
        data.results.find((dataset) => dataset.stac_id === stacId)?.id ?? null
      );
    },
    enabled: enabled && !!stacId,
    retry: false,
  });
};

export const TrainingDataset = ({
  link,
  datasetId,
  load,
}: {
  link: NonNullable<ReturnType<typeof datasetLink>>;
  datasetId?: string;
  load: boolean;
}) => {
  const access = useDatasetRowId(link, load);
  const { data: assets, isError } = useQuery({
    queryKey: ["model-dataset-assets", link.href],
    queryFn: ({ signal }) => fetchStacAssets(link.href, signal),
    enabled: load && access.data != null,
    staleTime: Infinity,
    retry: false,
  });
  const name = datasetId ?? link.title ?? link.href;
  const download = access.data != null ? assets?.download?.href : undefined;
  return (
    <div className="col-span-2 min-w-0">
      <dt className="text-xs text-grey">Dataset</dt>
      <dd className="break-words text-sm text-dark">
        {download ? (
          <a
            href={download}
            title="Download dataset (zip)"
            className="inline-block max-w-full rounded underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            {name}
          </a>
        ) : (
          name
        )}
        {(isError ||
          access.isError ||
          (access.data != null && assets && !assets.download)) && (
          <span className="block text-xs text-grey">Download unavailable</span>
        )}
      </dd>
    </div>
  );
};

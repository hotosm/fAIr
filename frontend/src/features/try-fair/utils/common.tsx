import { isAxiosError } from "axios";
import { TRY_FAIR_PAGE_CONTENT } from "@/constants/ui-contents/try-fair-contents";
import { TryFairMapOutputType, TryFairResolution } from "@/enums/try-fair";
import { BaseModelStacItem, ModelInput } from "@/features/try-fair/api/stac";
import { PointsIcon } from "@/components/ui/icons/points-icons";
import { ClusterIcon } from "@/components/ui/icons/cluster-icon";
import { PolygonIcon } from "@/components/ui/icons/polygon-icon";
import { LineIcon } from "@/components/ui/icons/line-icon";
import React from "react";
import { HOT_IMAGERY_COLLECTION_ID, TRY_FAIR_GRID_SIZE } from "@/config";
import { ImagerySource, ModelType, TileServiceType } from "@/enums";
import { getTileServerTypeFromURL } from "@/utils/regex-utils";
import {
  DatePreset,
  ResolutionPreset,
} from "@/features/try-fair/types/imagery-types";
import { BuildingIcon } from "@/components/ui/icons/buildings-icon";
import { SolarPanelIcon } from "@/components/ui/icons/solar-panel-icon";
import { TreesIcon } from "@/components/ui/icons/trees-icon";
import {
  AdvancedGuageIcon,
  BasicGuageIcon,
  IntermediateGuageIcon,
} from "@/components/ui/icons";
import type { IconProps } from "@/types";

// This is the default zoom level to start mapping.

export const TRY_FAIR_INITIAL_MAP_ZOOM = 18;

export const DEFAULT_FAIR_IMAGERY_CENTER: [number, number] = [
  -13.237922723117881, 8.474166946427818,
];
/** `cells` is how many grid cells per side the preset's icon draws. */
export const RESOLUTIONS: {
  value: TryFairResolution;
  label: string;
  cells: number;
}[] = [
  {
    value: TryFairResolution.LOW,
    label: TRY_FAIR_PAGE_CONTENT.sidebar.parameters.resolution.low,
    cells: 2,
  },
  {
    value: TryFairResolution.MID,
    label: TRY_FAIR_PAGE_CONTENT.sidebar.parameters.resolution.mid,
    cells: 3,
  },
  {
    value: TryFairResolution.HIGH,
    label: TRY_FAIR_PAGE_CONTENT.sidebar.parameters.resolution.high,
    cells: 4,
  },
];

export const CONFIDENCE_PRESETS: {
  value: number;
  label: string;
  Icon: React.FC<IconProps>;
}[] = [
  {
    value: 0.25,
    label: TRY_FAIR_PAGE_CONTENT.sidebar.parameters.confidence.low,
    Icon: BasicGuageIcon,
  },
  {
    value: 0.5,
    label: TRY_FAIR_PAGE_CONTENT.sidebar.parameters.confidence.mid,
    Icon: IntermediateGuageIcon,
  },
  {
    value: 0.75,
    label: TRY_FAIR_PAGE_CONTENT.sidebar.parameters.confidence.high,
    Icon: AdvancedGuageIcon,
  },
];

/** The Confidence preset a threshold falls under: the nearest one, the higher on a tie. */
export const getConfidencePreset = (threshold: number): number =>
  CONFIDENCE_PRESETS.reduce(
    (nearest, { value }) =>
      Math.abs(value - threshold) <= Math.abs(nearest - threshold)
        ? value
        : nearest,
    CONFIDENCE_PRESETS[0].value,
  );

export const overridesMatchDefaults = (
  overrides: Record<string, number | string | boolean>,
  defaults: Record<string, number | string | boolean>,
): boolean =>
  Object.entries(overrides).every(([key, value]) => defaults[key] === value);

/** Ground covered by one pixel of a 256 px Web Mercator tile, e.g. "26 cm" or "1.1 m". */
export const groundSizePerPixel = (zoom: number, latitude: number): string => {
  const metres =
    (156543.03392 * Math.cos((latitude * Math.PI) / 180)) / 2 ** zoom;
  return Math.round(metres * 100) < 100
    ? `${Math.round(metres * 100)} cm`
    : `${metres.toFixed(1)} m`;
};

export const OUTPUT_TYPES: {
  type: TryFairMapOutputType;
  label: string;
  icon: React.ReactNode;
}[] = [
  {
    type: TryFairMapOutputType.POINTS,
    label: "Points",
    icon: <PointsIcon />,
  },
  {
    type: TryFairMapOutputType.POLYGON,
    label: "Polygons",
    icon: <PolygonIcon />,
  },
  {
    type: TryFairMapOutputType.CLUSTER,
    label: "Clusters",
    icon: <ClusterIcon />,
  },
];

export const TRY_FAIR_RESOLUTION_ZOOM: Record<TryFairResolution, number> = {
  [TryFairResolution.LOW]: 18,
  [TryFairResolution.MID]: 19,
  [TryFairResolution.HIGH]: 20,
};

/** Zoom levels Advanced Settings accepts as a resolution. */
export const TRY_FAIR_ZOOM_RANGE = { min: 16, max: 24 } as const;

export type ModelZoom = { recommended: number; min: number; max: number };

/** The model's recommended zoom and range, else Mid within TRY_FAIR_ZOOM_RANGE. */
export const getModelZoom = (model: BaseModelStacItem | null): ModelZoom => {
  const zoom = model?.properties["fair:preview"]?.zoom;
  return {
    recommended:
      zoom?.recommended ?? TRY_FAIR_RESOLUTION_ZOOM[TryFairResolution.MID],
    min: zoom?.min ?? TRY_FAIR_ZOOM_RANGE.min,
    max: zoom?.max ?? TRY_FAIR_ZOOM_RANGE.max,
  };
};

/** A zoom as the Resolution preset with that zoom, else the zoom itself. */
export const getResolutionForZoom = (
  zoom: number,
): TryFairResolution | number =>
  Object.values(TryFairResolution).find(
    (preset) => TRY_FAIR_RESOLUTION_ZOOM[preset] === zoom,
  ) ?? zoom;

/** The resolution a model starts at: its recommended zoom. */
export const getModelDefaultResolution = (
  model: BaseModelStacItem | null,
): TryFairResolution | number => {
  const { recommended } = getModelZoom(model);
  return getResolutionForZoom(recommended);
};

export type KeptView = {
  imageryKey: string | null;
  center: [number, number];
};

/** The kept grid centre while its imagery is shown; a link's centre waits for the imagery to be known. */
export const keptGridCenter = (
  kept: KeptView | null,
  imageryKey: string | null,
): [number, number] | undefined =>
  kept && (kept.imageryKey === null || kept.imageryKey === imageryKey)
    ? kept.center
    : undefined;

/** The current zoom as a resolution, clamped to the next model's zoom range. */
export const resolutionKeptOnModelSwitch = (
  current: TryFairResolution | number,
  model: BaseModelStacItem,
): TryFairResolution | number => {
  const { min, max } = getModelZoom(model);
  const zoom =
    typeof current === "number" ? current : TRY_FAIR_RESOLUTION_ZOOM[current];
  return getResolutionForZoom(Math.min(max, Math.max(min, zoom)));
};

const HOT_OAM_ITEM_TILE_URL =
  /^https:\/\/(?:api|tiles)\.imagery\.hotosm\.org\/raster\/collections\/openaerialmap\/items\/([^/?#]+)\/tiles\/WebMercatorQuad\/\{z\}\/\{x\}\/\{y\}/;

type KeptImagery = {
  url: string | null;
  tileServiceType: TileServiceType | null;
  oamItemId: string | null;
};

/** The sample imagery a Models switch keeps as selected imagery, so the new model runs on the same view. */
export const imageryKeptOnModelSwitch = (
  mode: ModelType,
  sampleImageryUrl: string | undefined,
): KeptImagery | undefined => {
  if (mode === ModelType.IMAGERY || !sampleImageryUrl) return;
  const oamItemId = sampleImageryUrl.match(HOT_OAM_ITEM_TILE_URL)?.[1];
  if (oamItemId) return { url: null, tileServiceType: null, oamItemId };
  return {
    url: sampleImageryUrl,
    tileServiceType: getTileServerTypeFromURL(sampleImageryUrl),
    oamItemId: null,
  };
};

/**
 * The map output mode that matches a model's output geometry. The geometry is
 * carried as one of the model's keywords (point | line | polygon): point output
 * needs the circle layer, line and polygon render via the fill/line layers.
 */
export const getModelOutputType = (
  model: BaseModelStacItem,
): TryFairMapOutputType =>
  model.properties.keywords.includes("point")
    ? TryFairMapOutputType.POINTS
    : TryFairMapOutputType.POLYGON;

export const hasPolygonOutput = (model: BaseModelStacItem): boolean =>
  model.properties.keywords.includes("polygon") ||
  !model.properties.keywords.includes("point");

export const hasLineOutput = (model: BaseModelStacItem): boolean =>
  model.properties.keywords.includes("line");

export const outputTypesFor = (model: BaseModelStacItem | null | undefined) =>
  model && hasLineOutput(model)
    ? OUTPUT_TYPES.map((option) =>
        option.type === TryFairMapOutputType.POLYGON
          ? { ...option, label: "Lines", icon: <LineIcon /> }
          : option,
      )
    : OUTPUT_TYPES;

export const inputLabel = (input: ModelInput): string =>
  input.description ?? input.name;

/** Imagery of each input after the first: its `inputImagery` entry, else the preview's `pre_imagery` when `imageUri` is the preview imagery. */
export const getSecondaryImagery = (
  model: BaseModelStacItem,
  imageUri: string,
  inputImagery: Record<string, string> = {},
): { input: ModelInput; url: string }[] => {
  const preview = model.properties["fair:preview"];
  const previewUrl =
    imageUri === preview?.imagery.url ? preview.pre_imagery?.url : undefined;
  return model.properties["mlm:input"].slice(1).flatMap((input) => {
    const url = inputImagery[input.name] ?? previewUrl;
    return url ? [{ input, url }] : [];
  });
};

/** Tile URLs by input name, the first being `imageUri`. Throws when a required input lacks imagery. */
export const getModelImagery = (
  model: BaseModelStacItem,
  imageUri: string,
  inputImagery: Record<string, string> = {},
): Record<string, string> => {
  const [first, ...others] = model.properties["mlm:input"];
  if (!imageUri) throw new Error(`Choose imagery for: ${inputLabel(first)}.`);
  const imagery: Record<string, string> = {
    [first.name]: imageUri,
    ...Object.fromEntries(
      getSecondaryImagery(model, imageUri, inputImagery).map(
        ({ input, url }) => [input.name, url],
      ),
    ),
  };
  const missing = others.find(
    (input) => !input["fair:optional"] && !(input.name in imagery),
  );
  if (missing) {
    throw new Error(`Choose imagery for: ${inputLabel(missing)}.`);
  }
  return imagery;
};

// Prediction layer IDs (kept in sync with try-fair-prediction-results.tsx)
export const PREDICTION_LAYER_IDS = [
  "try-fair-predictions-fill",
  "try-fair-predictions-casing",
  "try-fair-predictions-outline",
  "try-fair-predictions-circle",
  "try-fair-predictions-cluster",
  "try-fair-predictions-cluster-count",
  "try-fair-predictions-choropleth-fill",
  "try-fair-predictions-choropleth-outline",
];

// ── Grid constants ───────────────────────────────────────────────────────────

export type SelectedGridSpec = { columns: number; rows: number };

/**
 * The draggable grid is a fixed N×N block of tiles. The cell COUNT never
 * changes — instead the on-screen size of the grid changes with the selected
 * resolution's tile zoom: higher resolution → finer/smaller tiles → the grid
 * (and its tile boundaries) shrinks; lower resolution → larger tiles → it
 * grows. The map is never zoomed for this. This same N×N tile block is exactly
 * what gets sent to the prediction backend.
 *
 * Controlled by the VITE_FAIR_GRID_SIZE environment variable (must be a
 * positive integer). Defaults to 5 if the variable is absent or invalid.
 */

export const SELECTED_GRID_SIZE = TRY_FAIR_GRID_SIZE;

export const DEFAULT_SELECTED_GRID: SelectedGridSpec = {
  columns: SELECTED_GRID_SIZE,
  rows: SELECTED_GRID_SIZE,
};

/** The grid footprint is a constant size, independent of zoom/resolution. */
export const getGridSpec = (): SelectedGridSpec => DEFAULT_SELECTED_GRID;

export const IMAGERY_SOURCES: { value: ImagerySource; label: string }[] = [
  { value: ImagerySource.OPEN_AERIAL_MAP, label: "OpenAerialMap" },
  { value: ImagerySource.CUSTOM, label: "Custom Imagery" },
];

export const IMAGERY_DATE_OPTIONS: { label: string; value: DatePreset }[] = [
  { label: "Any date", value: "" },
  { label: "Past week", value: "week" },
  { label: "Past month", value: "month" },
  { label: "Past year", value: "year" },
];

export const IMAGERY_RESOLUTION_PRESETS: {
  label: string;
  value: ResolutionPreset;
}[] = [
  { label: "Any resolution", value: "" },
  { label: "< 0.5 m", value: "lt05" },
  { label: "0.5 – 2 m", value: "05to2" },
  { label: "2 – 10 m", value: "2to10" },
  { label: "> 10 m", value: "gt10" },
];

export const DAY_MS = 86_400_000;

export const withinDate = (iso: string | null, preset: DatePreset): boolean => {
  if (!preset) return true;
  if (!iso) return false;
  const days = preset === "week" ? 7 : preset === "month" ? 30 : 365;
  return new Date(iso).getTime() >= Date.now() - days * DAY_MS;
};

export const formatGsd = (gsd: number | null): string => {
  if (gsd == null) return "N/A";
  return gsd < 1 ? `${Math.round(gsd * 100)} cm` : `${gsd.toFixed(1)} m`;
};

/** UTC date and time, as satellite scenes taken seconds apart differ only in time; date only for OpenAerialMap, where a time range can stand in for the capture time. */
export const formatAcquiredAt = ({
  acquiredAt,
  collection,
}: {
  acquiredAt: string | null;
  collection: string;
}): string => {
  if (!acquiredAt) return "Unknown date";
  const date = new Date(acquiredAt);
  if (Number.isNaN(date.getTime())) return acquiredAt;
  const [day, time] = date.toISOString().slice(0, 19).split("T");
  return collection === HOT_IMAGERY_COLLECTION_ID || time === "00:00:00"
    ? day
    : `${day} ${time} UTC`;
};

export const withinResolution = (
  gsd: number | null,
  preset: ResolutionPreset,
): boolean => {
  if (!preset) return true;
  if (gsd == null) return false;
  if (preset === "lt05") return gsd < 0.5;
  if (preset === "05to2") return gsd >= 0.5 && gsd <= 2;
  if (preset === "2to10") return gsd > 2 && gsd <= 10;
  return gsd > 10;
};

export const FEATURES_TO_MAP = [
  {
    label: "Buildings",
    Icon: BuildingIcon,
    value: "buildings",
  },
  {
    label: "Solar Panels",
    Icon: SolarPanelIcon,
    value: "solar-panel",
  },
  {
    label: "Trees",
    Icon: TreesIcon,
    value: "trees",
  },
];

/** ISO 3166-1 alpha-2 code → flag emoji (regional indicator symbols). */
export const flagEmoji = (code: string): string =>
  code.length === 2
    ? String.fromCodePoint(
        ...[...code.toUpperCase()].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65),
      )
    : "🏳️";

// Function to remove underscores from feature type
export const cleanFeatureLabel = (label: string) => {
  return (label ?? "").replace(/[-_]/g, " ");
};

/** A feature slug as shown to users, in sentence case: "solid-waste" reads "Solid waste". */
export const featureDisplayName = (label: string) => {
  const text = cleanFeatureLabel(label);
  return text.charAt(0).toUpperCase() + text.slice(1);
};

export function elapsedTime(createdAt: string, now: number): string {
  const minutes = Math.max(
    0,
    Math.floor((now - Date.parse(createdAt)) / 60000),
  );
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} hr ago`;
  return new Date(createdAt).toLocaleDateString();
}

const MODEL_UNAVAILABLE_STATUSES = [502, 503, 504];

/** A plain message when the model service is unreachable; undefined leaves the default error text. */
export const predictErrorMessage = (error: unknown): string | undefined => {
  if (!isAxiosError(error)) return undefined;
  // A 503 from the serving gateway carries no CORS headers, so browsers report it as a network error.
  const unreachable =
    error.code === "ERR_NETWORK" ||
    MODEL_UNAVAILABLE_STATUSES.includes(error.response?.status ?? 0);
  return unreachable
    ? "The model isn’t responding. It may still be starting; try again in a minute."
    : undefined;
};

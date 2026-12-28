import {
  getModelMetrics,
  splitCounts,
} from "@/features/try-fair/components/model-picker/model-card-extras";
import type { OAMImageryItem } from "@/features/try-fair/api/hot-imagery";
import { upperFirst } from "@/features/try-fair/utils/model-input-names";
import type { BaseModelStacItem } from "@/features/try-fair/api/stac";
import type { Answer } from "@/features/dataset-catalog/utils/licenses";
import type {
  DownloadFile,
  Fact,
  KeyFact,
} from "@/features/dataset-catalog/components/detail-parts";
import type {
  CatalogEntry,
  DatasetRow,
  PredictionRow,
} from "@/features/dataset-catalog/types";
import {
  entryPath,
  formatDay,
  labelCount,
  labelsGeojsonUrl,
} from "@/features/dataset-catalog/utils/entries";
import { imageryCogKeys } from "@/features/dataset-catalog/utils/snippets";

export const imagerySourceName = (url = ""): string => {
  if (/openaerialmap|imagery\.hotosm\.org/.test(url)) return "OpenAerialMap";
  return "Custom imagery";
};

const inputSuffix = (key: string, prefix: string) =>
  key === prefix ? "" : `, ${key.slice(prefix.length + 1)}`;

/** Basic keeps the files a mapper opens directly; Advanced lists all of them. */
export const datasetFiles = (
  dataset: DatasetRow,
  advanced: boolean,
): DownloadFile[] => {
  const { assets } = dataset.stac;
  const file = (key: string, title: string) =>
    assets[key] && { title, href: assets[key].href };
  const cogs = imageryCogKeys(assets).map((key) =>
    file(key, `Imagery${inputSuffix(key, "imagery")} (GeoTIFF)`),
  );
  const pmtiles = Object.keys(assets)
    .filter((key) => key.startsWith("imagery_pmtiles"))
    .map((key) =>
      file(key, `Imagery${inputSuffix(key, "imagery_pmtiles")} (PMTiles)`),
    );
  const files = [
    file("download", "All files (ZIP)"),
    {
      title: "Labels (GeoJSON)",
      href: labelsGeojsonUrl(dataset),
      saveAs: `${dataset.stac_id}-labels.geojson`,
    },
    ...(advanced
      ? [
          file("labels_parquet", "Labels (GeoParquet)"),
          file("tiles_parquet", "Tile index (GeoParquet)"),
          ...cogs,
          ...pmtiles,
          file("labels_pmtiles", "Labels for web maps (PMTiles)"),
        ]
      : []),
  ];
  return files.filter((each) => each !== undefined);
};

export const predictionFiles = (
  prediction: PredictionRow,
  advanced: boolean,
): DownloadFile[] => {
  const { assets } = prediction;
  if (!assets) return [];
  const geojson: DownloadFile = {
    title: "Features (GeoJSON)",
    href: assets.geojson,
    saveAs: `${prediction.stac_id}.geojson`,
  };
  if (!advanced) return [geojson];
  return [
    geojson,
    {
      title: "Features (GeoParquet)",
      href: assets.geoparquet,
    },
    ...(assets.pmtiles
      ? [
          {
            title: "Features for web maps (PMTiles)",
            href: assets.pmtiles,
          },
        ]
      : []),
  ];
};

/** The catalog holds some provider names percent-encoded; one that isn't valid UTF-8 stays as it is. */
const decodeName = (name: string): string => {
  try {
    return name.replace(/(%[0-9A-F]{2})+/gi, (code) =>
      decodeURIComponent(code),
    );
  } catch (error) {
    if (error instanceof URIError) return name;
    throw error;
  }
};

export const imageryProviders = (images: OAMImageryItem[]): string =>
  [...new Set(images.map(({ provider }) => provider))]
    .map(decodeName)
    .join(" and ");

/** "Vantor, 5 Feb 2026, 39 cm/px", as far as the imagery's catalog says. */
export const imageryDescription = (
  url: string,
  images: OAMImageryItem[],
): string => {
  if (images.length === 0) return imagerySourceName(url);
  if (images.length > 1)
    return `${images.length} images, ${imageryProviders(images)}`;
  const [item] = images;
  return [
    imageryProviders(images),
    item.acquiredAt && formatDay(item.acquiredAt),
    item.gsd && formatResolution(item.gsd),
  ]
    .filter(Boolean)
    .join(", ");
};

export const formatResolution = (metres: number): string => {
  const centimetres = metres * 100;
  return `${centimetres.toFixed(centimetres < 10 ? 1 : 0)} cm/px`;
};

const COUNTRY_NAMES = new Intl.DisplayNames("en", { type: "region" });

export const formatFileSize = (bytes: number): string => {
  const [size, unit] =
    bytes >= 1e9
      ? [bytes / 1e9, "GB"]
      : bytes >= 1e6
        ? [bytes / 1e6, "MB"]
        : [bytes / 1e3, "KB"];
  return `${size.toFixed(size < 10 ? 1 : 0)} ${unit}`;
};

/** What decides whether a model can be trained on the dataset; a fact it doesn't record is left out. */
export const trainingFacts = (
  dataset: DatasetRow,
  { tileCount, tileShape, gsd }: CatalogEntry,
): KeyFact[] => {
  const labels = labelCount(dataset);
  const classes = Math.max(
    0,
    ...(dataset.stac.properties["label:classes"] ?? []).map(
      (property) => property.classes.length,
    ),
  );
  const location = dataset.stac.properties["fair:location"];
  return [
    ...(location
      ? [
          {
            label: "Location",
            value: [
              ...new Set([
                location.name,
                COUNTRY_NAMES.of(location.country_code),
              ]),
            ]
              .filter(Boolean)
              .join(", "),
          },
        ]
      : []),
    ...(tileCount !== undefined
      ? [{ label: "Tiles", value: tileCount.toLocaleString() }]
      : []),
    ...(tileShape
      ? [
          {
            label: "Tile size",
            value: `${tileShape[1]} × ${tileShape[0]} px`,
          },
        ]
      : []),
    ...(gsd !== undefined
      ? [
          {
            label: "Resolution",
            value: formatResolution(gsd),
          },
        ]
      : []),
    {
      label: "Labels",
      value:
        labels === null
          ? "Not recorded"
          : `${labels.toLocaleString()}${classes ? ` in ${classes} ${classes === 1 ? "class" : "classes"}` : ""}`,
    },
  ];
};

export const formatArea = (km2: number | null): string =>
  km2 === null
    ? "Not recorded"
    : `${km2.toLocaleString(undefined, {
        maximumFractionDigits: km2 < 1 ? 3 : km2 < 10 ? 1 : 0,
      })} km²`;

export const LOADING = { value: "Loading", isLoading: true };

export const validationAnswer = (
  summary: { tiles: number; checked: number; accepted: number } | null,
): Answer => {
  if (!summary || summary.tiles === 0)
    return { value: "Not validated", warn: true };
  const { tiles, checked, accepted } = summary;
  const share = (part: number, whole: number) =>
    `${Math.floor((part / whole) * 100)}%`;
  if (checked < tiles)
    return {
      value: "In progress",
      note: `${share(checked, tiles)} of ${tiles.toLocaleString()} tiles checked`,
      warn: true,
    };
  return {
    value: "Validated",
    note: `${share(accepted, checked)} of ${tiles.toLocaleString()} tiles correct`,
  };
};

export const modelAccuracy = (model?: BaseModelStacItem): Answer => {
  const [metric] = model ? getModelMetrics(model) : [];
  if (!model || !metric) return { value: "Not reported" };
  const { test, validate } = splitCounts(model);
  const images = test ? "test" : validate && "validation";
  return {
    value: `${metric.name.replace(/\s*@.*/, "")} ${metric.value}`,
    info: images
      ? `${metric.name}, measured on the model's ${images} images, not on this area`
      : metric.name,
  };
};

export const citation = (
  { username, createdAt, title, ...entry }: CatalogEntry,
  version?: string,
): string => {
  const name = version ? `${title}, version ${version}` : title;
  const url = window.location.origin + entryPath(entry);
  return `${username} (${new Date(createdAt).getFullYear()}). ${name}. fAIr. ${url}`;
};

export const settingFacts = (params: Record<string, unknown>): Fact[] =>
  Object.entries(params)
    .filter(([, value]) => value !== "")
    .map(([key, value]) => {
      const text = String(value);
      const label = parameterLabel(key);
      return /^https?:/.test(text) && URL.canParse(text)
        ? { label, value: new URL(text).host, copy: { text, what: "link" } }
        : { label, value: text };
    });

const PARAMETER_WORDS = new Map([
  ["geojson", "GeoJSON"],
  ["uri", "link"],
  ["url", "link"],
]);

/** A pipeline parameter key in sentence case, such as "Buildings GeoJSON link". */
export const parameterLabel = (key: string) =>
  upperFirst(
    key
      .split("_")
      .filter(Boolean)
      .map((word) => PARAMETER_WORDS.get(word.toLowerCase()) ?? word)
      .join(" "),
  );

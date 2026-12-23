import { isAxiosError } from "axios";
import { BASE_API_URL } from "@/config";
import type {
  BaseModelStacItem,
  HyperParamSpec,
} from "@/features/try-fair/api/stac";
import { geoJSONInputNames } from "@/features/try-fair/utils/model-input-names";

export type OSMTags = Record<string, string[]>;

export type GeometryType = "point" | "line" | "polygon";

export type GeoJSONInput = {
  key: string;
  label: string;
  noun: string;
  items: string;
  osmTags: OSMTags;
  /** Null when the model keywords name no geometry, so OpenStreetMap can't be queried. */
  geometryType: GeometryType | null;
};

/** `tags` is set only when the user edited the model's default tags. */
export type GeoJSONSource =
  | { source: "raw-data"; tags?: OSMTags }
  | { source: "postpass"; tags?: OSMTags }
  | { source: "map-request"; id: number; name: string }
  | { source: "link"; url: string }
  | { source: "file"; url: string; name: string };

export type OSMSourceKind = "raw-data" | "postpass";

export const DEFAULT_GEOJSON_SOURCE: GeoJSONSource = { source: "raw-data" };

const GEOJSON_URI_SUFFIX = "_geojson_uri";

export const isGeoJSONInputParam = (spec: HyperParamSpec): boolean =>
  spec.type === "str" && !spec.values && spec.key.endsWith(GEOJSON_URI_SUFFIX);

type OSMTaggedClass = { "fair:osm_tags"?: OSMTags };

/** Merges class tags by key like `model_osm_tags` in fair-py-ops. */
const modelClassOSMTags = (model: BaseModelStacItem): OSMTags => {
  const classes = (model.properties["mlm:output"] ?? []).find(
    (output) => output["classification:classes"]?.length,
  )?.["classification:classes"] as OSMTaggedClass[] | undefined;
  const merged: OSMTags = {};
  for (const modelClass of classes ?? []) {
    for (const [key, values] of Object.entries(
      modelClass["fair:osm_tags"] ?? {},
    )) {
      merged[key] =
        values.includes("*") || merged[key]?.includes("*")
          ? ["*"]
          : [...new Set([...(merged[key] ?? []), ...values])].sort();
    }
  }
  return merged;
};

const modelGeometryType = (model: BaseModelStacItem): GeometryType | null =>
  (["polygon", "line", "point"] as const).find((type) =>
    (model.properties.keywords ?? []).includes(type),
  ) ?? null;

export const getGeoJSONInputs = (
  model: BaseModelStacItem | null | undefined,
): GeoJSONInput[] => {
  if (!model) return [];
  const hyperparameters = model.properties["mlm:hyperparameters"] ?? {};
  return (model.properties["fair:hyperparameters_spec"] ?? [])
    .filter(
      (spec) =>
        isGeoJSONInputParam(spec) && `inference.${spec.key}` in hyperparameters,
    )
    .map((spec) => {
      const ownTags = (spec as HyperParamSpec & { "fair:osm_tags"?: OSMTags })[
        "fair:osm_tags"
      ];
      const geometryType = modelGeometryType(model);
      const osmTags = ownTags ?? modelClassOSMTags(model);
      return {
        key: spec.key,
        ...geoJSONInputNames(spec.key, geometryType, osmTags),
        osmTags,
        geometryType,
      };
    });
};

/** One tag per key, as `key=*` or `key=a|b`. */
export const osmTagRows = (tags: OSMTags): string[] =>
  Object.entries(tags).map(([key, values]) =>
    values.includes("*") ? `${key}=*` : `${key}=${values.join("|")}`,
  );

export const osmTagsLabel = (tags: OSMTags): string =>
  osmTagRows(tags).join(", ");

export const sourceOSMTags = (
  input: GeoJSONInput,
  source: GeoJSONSource,
): OSMTags =>
  (source.source === "raw-data" || source.source === "postpass"
    ? source.tags
    : undefined) ?? input.osmTags;

/** Reads `key`, `key=*` or `key=a|b`; null when there is no key. */
export const parseOSMTag = (text: string): [string, string[]] | null => {
  const [key, value = "*"] = text.split("=", 2).map((part) => part.trim());
  if (!key) return null;
  const values = value
    .split("|")
    .map((part) => part.trim())
    .filter(Boolean);
  return [key, values.length === 0 || values.includes("*") ? ["*"] : values];
};

export const osmTagsFromRows = (rows: string[]): OSMTags =>
  Object.fromEntries(
    rows.flatMap((row) => {
      const tag = parseOSMTag(row);
      return tag ? [tag] : [];
    }),
  );

/** OpenStreetMap tags of a feature: under `tags` from the Raw Data API and Postpass, flat in other files. */
const featureTags = (feature: GeoJSON.Feature): Record<string, unknown> => {
  const tags = feature.properties?.tags;
  return tags && typeof tags === "object" ? tags : (feature.properties ?? {});
};

export const countFeaturesByTag = (
  collection: GeoJSON.FeatureCollection,
  tags: OSMTags,
): Record<string, number> =>
  Object.fromEntries(
    Object.entries(tags).map(([key, values]) => [
      key,
      collection.features.filter((feature) => {
        const value = featureTags(feature)[key];
        return (
          value != null && (values.includes("*") || values.includes(`${value}`))
        );
      }).length,
    ]),
  );

const parseUrl = (value: string): URL | null => {
  try {
    return new URL(value);
  } catch {
    // Not a URL at all: callers treat it as invalid.
    return null;
  }
};

export const isHttpsUrl = (value: string) =>
  parseUrl(value)?.protocol === "https:";

/** An uploaded file is served by the fAIr API, so a shared link can't point a file source elsewhere. */
export const isUploadUrl = (value: string) => {
  const url = parseUrl(value);
  const api = parseUrl(BASE_API_URL);
  return Boolean(
    url &&
    api &&
    url.origin === api.origin &&
    url.pathname.includes("/predictions/uploads/"),
  );
};

// Only this feature's own errors are worded for users; library errors get the fallback.
export const errorText = (error: unknown, fallback: string) =>
  error instanceof Error &&
  !isAxiosError(error) &&
  !(error instanceof SyntaxError) &&
  error.message
    ? error.message
    : fallback;

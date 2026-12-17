import axios from "axios";
import { POSTPASS_API_URL, RAW_DATA_API_URL } from "@/config";
import { API_ENDPOINTS, apiClient } from "@/services";
import { getSinglePrediction } from "@/features/user-profile/api/get-predictions";
import { lowerFirst } from "@/features/try-fair/utils/model-input-names";
import {
  DEFAULT_GEOJSON_SOURCE,
  type GeoJSONInput,
  type GeoJSONSource,
  type GeometryType,
  type OSMSourceKind,
  type OSMTags,
  sourceOSMTags,
} from "@/features/try-fair/utils/model-inputs";

export type BBox = [number, number, number, number];

const RAW_DATA_POLL_MS = 2000;
const RAW_DATA_MAX_POLLS = 90;

const bboxPolygon = ([west, south, east, north]: BBox) => ({
  type: "Polygon" as const,
  coordinates: [
    [
      [west, south],
      [east, south],
      [east, north],
      [west, north],
      [west, south],
    ],
  ],
});

/** Raw Data API spells "any value" as an empty list. */
const rawDataTags = (tags: OSMTags) =>
  Object.fromEntries(
    Object.entries(tags).map(([key, values]) => [
      key,
      values.includes("*") ? [] : values,
    ]),
  );

export const exportRawDataGeoJSON = async (
  tags: OSMTags,
  geometryType: GeometryType,
  bbox: BBox,
  signal?: AbortSignal,
): Promise<string> => {
  const { data: task } = await axios.post<{ task_id: string }>(
    `${RAW_DATA_API_URL}/snapshot/`,
    {
      geometry: bboxPolygon(bbox),
      outputType: "geojson",
      bindZip: false,
      filters: { tags: { all_geometry: { join_or: rawDataTags(tags) } } },
      geometryType: [geometryType],
      // Keep features that cross the area's edge, as the Postpass query does.
      useStWithin: false,
    },
    { signal },
  );
  for (let poll = 0; poll < RAW_DATA_MAX_POLLS; poll++) {
    const { data } = await axios.get<{
      status: string;
      result?: { download_url?: string };
    }>(`${RAW_DATA_API_URL}/tasks/status/${task.task_id}/`, { signal });
    if (data.status === "SUCCESS" && data.result?.download_url) {
      return data.result.download_url;
    }
    if (data.status === "FAILURE" || data.status === "REVOKED") {
      throw new Error("Couldn't fetch from OpenStreetMap. Try again.");
    }
    await new Promise((resolve) => setTimeout(resolve, RAW_DATA_POLL_MS));
  }
  throw new Error("Fetching from OpenStreetMap is taking too long. Try again.");
};

const sqlString = (value: string) => `'${value.replace(/'/g, "''")}'`;

const postpassTagFilter = (tags: OSMTags) =>
  Object.entries(tags)
    .map(([key, values]) =>
      values.includes("*")
        ? `tags ? ${sqlString(key)}`
        : `tags->>${sqlString(key)} IN (${values.map(sqlString).join(", ")})`,
    )
    .join(" OR ");

/** Postpass keeps closed ways such as destroyed:building as lines, so a polygon query also turns those into polygons. */
export const postpassGeoJSONUrl = (
  tags: OSMTags,
  geometryType: GeometryType,
  [west, south, east, north]: BBox,
): string => {
  const where = `(${postpassTagFilter(tags)}) AND geom && ST_MakeEnvelope(${west}, ${south}, ${east}, ${north}, 4326)`;
  const sql =
    geometryType === "polygon"
      ? `SELECT osm_type, osm_id, tags, geom FROM postpass_polygon WHERE ${where} UNION ALL SELECT osm_type, osm_id, tags, ST_Multi(ST_MakePolygon(ST_GeometryN(geom, 1))) AS geom FROM postpass_line WHERE ${where} AND ST_NumGeometries(geom) = 1 AND ST_IsClosed(geom) AND ST_NPoints(geom) > 3`
      : `SELECT osm_type, osm_id, tags, geom FROM postpass_${geometryType} WHERE ${where}`;
  return `${POSTPASS_API_URL}?${new URLSearchParams({ data: sql })}`;
};

const exportKey = (tags: OSMTags, geometryType: GeometryType, bbox: BBox) =>
  JSON.stringify([tags, geometryType, bbox]);

/** Raw Data API exports fetched in the Model input dialog, reused when the model runs on the same tags and area. */
const fetchedExports = new Map<string, string>();

export const fetchFeatureCollection = async (
  url: string,
  signal?: AbortSignal,
): Promise<GeoJSON.FeatureCollection> => {
  const { data } = await axios.get<GeoJSON.FeatureCollection>(url, { signal });
  if (data?.type !== "FeatureCollection" || !Array.isArray(data.features)) {
    throw new Error(
      "This link doesn't return a GeoJSON FeatureCollection. Check the link or choose a file.",
    );
  }
  return data;
};

export const fetchOSMFeatures = async (
  kind: OSMSourceKind,
  tags: OSMTags,
  geometryType: GeometryType,
  bbox: BBox,
  signal?: AbortSignal,
): Promise<GeoJSON.FeatureCollection> => {
  if (kind === "postpass") {
    return fetchFeatureCollection(
      postpassGeoJSONUrl(tags, geometryType, bbox),
      signal,
    );
  }
  const url = await exportRawDataGeoJSON(tags, geometryType, bbox, signal);
  fetchedExports.set(exportKey(tags, geometryType, bbox), url);
  return fetchFeatureCollection(url, signal);
};

/** The result GeoJSON of a map request; its presigned link is asked for when needed, as it expires. */
export const mapRequestGeoJSONUrl = async (id: number): Promise<string> => {
  const url = (await getSinglePrediction(String(id))).assets?.geojson;
  if (!url)
    throw new Error(
      "This map request doesn't have a result to use. Choose another one.",
    );
  return url;
};

/** A map request result link that doesn't expire, for a model that may read it much later. */
const mapRequestInputUrl = async (id: number): Promise<string> => {
  const { data } = await apiClient.get<{ input_url?: string }>(
    API_ENDPOINTS.GET_OFFLINE_PREDICTION_RESULT(id),
  );
  if (!data.input_url)
    throw new Error(
      "This map request doesn't have a result to use. Choose another one.",
    );
  return data.input_url;
};

export const uploadGeoJSONInput = async (file: File): Promise<string> => {
  const form = new FormData();
  form.append("file", file);
  const { data } = await apiClient.post<{ url: string }>(
    API_ENDPOINTS.UPLOAD_PREDICTION_INPUT,
    form,
  );
  return data.url;
};

/** `onFetch` is called when an input's request starts (false) and ends (true); inputs needing no request are skipped. */
export const resolveGeoJSONInputs = async (
  inputs: GeoJSONInput[],
  sources: Record<string, GeoJSONSource>,
  bbox: BBox,
  signal?: AbortSignal,
  onFetch?: (input: GeoJSONInput, done: boolean) => void,
): Promise<Record<string, string>> => {
  const fetching = async (input: GeoJSONInput, request: Promise<string>) => {
    onFetch?.(input, false);
    const url = await request;
    onFetch?.(input, true);
    return url;
  };
  return Object.fromEntries(
    await Promise.all(
      inputs.map(async (input) => {
        const source = sources[input.key] ?? DEFAULT_GEOJSON_SOURCE;
        if (source.source === "link" || source.source === "file")
          return [input.key, source.url];
        if (source.source === "map-request")
          return [
            input.key,
            await fetching(input, mapRequestInputUrl(source.id)),
          ];
        const { geometryType } = input;
        const osmTags = sourceOSMTags(input, source);
        const hasTags =
          Object.keys(osmTags).length > 0 &&
          Object.values(osmTags).every((values) => values.length > 0);
        if (!hasTags || !geometryType)
          throw new Error(
            `This model doesn't say which OpenStreetMap data to fetch for ${lowerFirst(input.label)}. Choose a map request, a file or a link.`,
          );
        switch (source.source) {
          case "postpass":
            return [input.key, postpassGeoJSONUrl(osmTags, geometryType, bbox)];
          case "raw-data":
            return [
              input.key,
              fetchedExports.get(exportKey(osmTags, geometryType, bbox)) ??
                (await fetching(
                  input,
                  exportRawDataGeoJSON(osmTags, geometryType, bbox, signal),
                )),
            ];
        }
      }),
    ),
  );
};

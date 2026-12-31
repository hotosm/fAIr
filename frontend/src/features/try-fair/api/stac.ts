import axios, { CanceledError } from "axios";
import { BBOX } from "@/types";
import { isGeoJSONInputParam } from "@/features/try-fair/utils/model-inputs";

// ── STAC types ────────────────────────────────────────────────────────────────

export type HyperParamSpec = {
  key: string;
  type: "float" | "int" | "str" | "bool";
  default: number | string | boolean;
  description: string;
  min?: number;
  max?: number;
  values?: string[];
};

type StacAsset = {
  href: string;
  [k: string]: unknown;
};

export type FairPreview = {
  center: [number, number];
  bbox?: BBOX;
  zoom: { recommended: number; min?: number; max?: number };
  imagery: { url: string; type?: string; name?: string; attribution?: string };
  pre_imagery?: { url: string; type?: string; name?: string };
  thumbnail_href?: string;
  place?: { name?: string; country?: string; country_code?: string };
};

export type ClassificationClass = {
  value: number;
  name: string;
  title?: string;
  color_hint?: string;
  nodata?: boolean;
};

export type ModelOutput = {
  name: string;
  variables?: (string | { name: string })[];
  "classification:classes"?: ClassificationClass[];
};

/** Datacube extension Variable Object, as referenced by an MLM output's `variables`. */
export type CubeVariable = {
  description?: string;
  values?: (number | string | boolean)[];
  extent?: [number | null, number | null];
  nodata?: number | string;
};

export type MetricSpec = { key: string; name: string; description?: string };

/** An MLM input; `fair:optional` inputs may be left out of a prediction. */
export type ModelInput = {
  name: string;
  description?: string;
  bands?: unknown[];
  "fair:optional"?: boolean;
};

export type StacProvider = {
  name: string;
  description?: string;
  url?: string;
  /** STAC provider roles: "producer", "licensor", "processor", "host". */
  roles?: string[];
};

export type BaseModelStacItem = {
  id: string;
  bbox?: BBOX;
  geometry?: GeoJSON.Geometry | null;
  type: "Feature";
  properties: {
    title: string;
    description: string;
    deprecated: boolean;
    license?: string;
    "mlm:name": string;
    "mlm:architecture": string;
    /** MLM: the pretraining dataset or weights, as a URL or a name. */
    "mlm:pretrained_source"?: string | null;
    "mlm:total_parameters"?: number;
    "fair:flops"?: number;
    "mlm:tasks": string[];
    "mlm:framework": string;
    "fair:pinned": boolean;
    "mlm:hyperparameters": Record<string, string | number | boolean>;
    "mlm:input": ModelInput[];
    "mlm:output"?: ModelOutput[];
    "cube:variables"?: Record<string, CubeVariable>;
    "fair:hyperparameters_spec": HyperParamSpec[];
    "fair:preview"?: FairPreview;
    "fair:base_model_title"?: string;
    "fair:category": string;
    /** STAC common metadata: ground resolution of the training imagery, in metres per pixel. */
    gsd?: number;
    "fair:metrics_spec"?: MetricSpec[];
    "fair:metrics"?: Record<string, number | string>;
    /** The base model's scores on the same samples as `fair:metrics`. */
    "fair:baseline_metrics"?: Record<string, number | string>;
    "fair:split_spec"?: { strategy?: string; description?: string };
    "fair:split"?: {
      train_count?: number;
      val_count?: number;
      test_count?: number;
    };
    "fair:dataset_id"?: string;
    "fair:labeled_chip_count"?: number;
    "fair:training_started_at"?: string;
    "fair:training_duration_seconds"?: number;
    version?: string;
    keywords: string[];
    providers: StacProvider[];
  };
  assets: {
    model?: StacAsset;
    "mlm:inference-endpoint"?: StacAsset;
    "source-code"?: StacAsset;
    readme?: StacAsset;
    /** GeoJSON with one area per STAC ML-AOI `ml-aoi:split` value. */
    splits?: StacAsset;
    [key: string]: StacAsset | undefined;
  };
  links?: { rel: string; href: string; title?: string }[];
};

export const fetchSplitAreas = async (href: string, signal: AbortSignal) => {
  const response = await fetch(href, { signal });
  if (!response.ok)
    throw new Error(`Split areas ${href} returned ${response.status}`);
  return (await response.json()) as GeoJSON.FeatureCollection;
};

/** The dataset's source imagery tile URL when it is https, otherwise null. */
export const fetchSourceImagery = async (href: string, signal: AbortSignal) => {
  const response = await fetch(href, { signal });
  if (!response.ok)
    throw new Error(`Dataset item ${href} returned ${response.status}`);
  const item: { properties?: Record<string, unknown> } = await response.json();
  const imagery = item.properties?.["fair:source_imagery"];
  return typeof imagery === "string" && imagery.startsWith("https://")
    ? imagery
    : null;
};

export const fetchStacAssets = async (href: string, signal: AbortSignal) => {
  const response = await fetch(href, { signal });
  if (!response.ok)
    throw new Error(`STAC item ${href} returned ${response.status}`);
  return ((await response.json()) as Pick<BaseModelStacItem, "assets">).assets;
};

/** Per-epoch losses in a local model's `training-metrics` asset. */
export type TrainingMetrics = {
  epochs: number[];
  train_loss: number[];
  val_loss: number[];
};

export const fetchTrainingMetrics = async (
  href: string,
  signal: AbortSignal,
) => {
  const response = await fetch(href, { signal });
  if (!response.ok)
    throw new Error(`Training metrics ${href} returned ${response.status}`);
  const metrics = await response.json();
  if (!Array.isArray(metrics.train_loss) || !Array.isArray(metrics.val_loss))
    throw new Error(`Training metrics ${href} lack train_loss or val_loss`);
  return metrics as TrainingMetrics;
};

/** A single inference-time parameter resolved from the STAC item */
export type InferenceParam = {
  key: string;
  value: number | string | boolean;
  spec: HyperParamSpec;
};

// ── Helpers ───────────────────────────────────────────────────────────────────

/**
 * Extract only the inference-time hyperparameters from a model's STAC item.
 * Reads keys prefixed with "inference." from mlm:hyperparameters, then pairs
 * each with its entry in fair:hyperparameters_spec for min / max. The item's own
 * value is the default, so a local model starts from its tuned values.
 */
export const getInferenceParams = (
  item: BaseModelStacItem,
): InferenceParam[] => {
  const hyper = item.properties["mlm:hyperparameters"];
  const specs = item.properties["fair:hyperparameters_spec"] ?? [];

  return Object.entries(hyper)
    .filter(([k]) => k.startsWith("inference."))
    .flatMap(([k, value]) => {
      const paramKey = k.replace("inference.", "");
      const spec = specs.find((s) => s.key === paramKey);
      // GeoJSON inputs have their own picker.
      if (!spec || isGeoJSONInputParam(spec)) return [];
      return [
        {
          key: paramKey,
          value: value as number | string | boolean,
          spec: { ...spec, default: value as number | string | boolean },
        },
      ];
    });
};

export type PredictPayload = {
  model_uri: string;
  imagery: Record<string, string>;
  bbox: BBOX;
  zoom: number;
  params: Record<string, number | string | boolean>;
};

const pause = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        resolve();
      },
      { once: true },
    );
  });

type RequestError = { code?: string; response?: { status?: number } };

const isModelStarting = (error: unknown): boolean => {
  const { code, response } = (error ?? {}) as RequestError;
  return (
    code === "ERR_NETWORK" ||
    code === "ECONNABORTED" ||
    [502, 503, 504].includes(response?.status ?? 0)
  );
};

/** Resolve once the model behind `inferenceEndpoint` answers its health check; a cold model takes a while to start. */
export const waitForModel = async (
  inferenceEndpoint: string,
  signal?: AbortSignal,
  { intervalMs = 2_000, timeoutMs = 300_000 } = {},
): Promise<void> => {
  const healthUrl = new URL("/health", inferenceEndpoint).href;
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    try {
      await axios.get(healthUrl, { timeout: 30_000, signal });
      return;
    } catch (error) {
      if (signal?.aborted || !isModelStarting(error)) throw error;
      if (Date.now() >= deadline) {
        throw new Error(
          "The model took too long to start. Try again in a few minutes.",
        );
      }
    }
    await pause(intervalMs, signal);
    if (signal?.aborted) throw new CanceledError();
  }
};

/** POST to the model's mlm:inference-endpoint and return a GeoJSON FeatureCollection. */
export const runPredict = async (
  inferenceEndpoint: string,
  payload: PredictPayload,
  signal?: AbortSignal,
): Promise<GeoJSON.FeatureCollection> => {
  const { data } = await axios.post(inferenceEndpoint, payload, {
    timeout: 300_000,
    signal,
  });
  return data;
};

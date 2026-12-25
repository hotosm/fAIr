import { useMutation } from "@tanstack/react-query";
import {
  BaseModelStacItem,
  runPredict,
  waitForModel,
} from "@/features/try-fair/api/stac";
import { TryFairResolution } from "@/enums/try-fair";
import { BBOX } from "@/types";
import { getModelImagery } from "@/features/try-fair/utils/common";
import { getTileZoomForResolution } from "@/features/try-fair/utils/tile-math";
import { useCallback, useEffect, useRef, useState } from "react";
import { resolveGeoJSONInputs } from "@/features/try-fair/api/model-input-sources";
import {
  getGeoJSONInputs,
  GeoJSONSource,
} from "@/features/try-fair/utils/model-inputs";
import { fetchStageLabel } from "@/features/try-fair/utils/model-input-names";

/** A `pending` stage is listed but not started yet. */
export type PredictStage = {
  key: string;
  label: string;
  done: boolean;
  pending?: boolean;
};
export type PredictResult = {
  predictions: GeoJSON.FeatureCollection;
  bbox: BBOX;
  gridZoom: number;
  modelId: string;
  imageUri: string;
  inputImagery?: Record<string, string>;
  resolution: TryFairResolution | number;
  params: Record<string, number | string | boolean>;
};

type PredictArgs = {
  /** STAC item — provides the inference endpoint URL. */
  model: BaseModelStacItem;
  modelUri: string;
  imageUri: string;
  /** Tile URLs of the model inputs after the first, by input name. */
  inputImagery?: Record<string, string>;
  bbox: BBOX;
  /** Exact tile zoom used to build the bbox from draggable grid tile boundaries. */
  gridZoom?: number;
  resolution: TryFairResolution | number;
  params: Record<string, number | string | boolean>;
  /** A GeoJSON input missing here is read from OpenStreetMap. */
  inputSources?: Record<string, GeoJSONSource>;
};

export const useFairPredict = (initialResult: PredictResult | null = null) => {
  const abortControllerRef = useRef<AbortController | null>(null);
  const [result, setResult] = useState(initialResult);
  const [stages, setStages] = useState<PredictStage[]>([]);
  const setStage = useCallback(
    (stage: PredictStage) =>
      setStages((current) =>
        current.some(({ key }) => key === stage.key)
          ? current.map((item) => (item.key === stage.key ? stage : item))
          : [...current.slice(0, -1), stage, ...current.slice(-1)],
      ),
    [],
  );

  useEffect(() => () => abortControllerRef.current?.abort(), []);
  const { mutate, isPending, error, reset } = useMutation<
    PredictResult,
    Error,
    PredictArgs
  >({
    // The default networkMode pauses an offline run before it has an abort signal, then resumes it on reconnect.
    networkMode: "always",
    mutationFn: async ({
      model,
      modelUri,
      imageUri,
      inputImagery,
      bbox,
      gridZoom,
      resolution,
      params,
      inputSources = {},
    }) => {
      const inferenceEndpoint = model.assets["mlm:inference-endpoint"]?.href;
      if (!inferenceEndpoint) {
        throw new Error("Selected model is missing an inference endpoint.");
      }

      const controller = new AbortController();
      abortControllerRef.current = controller;
      const wakeUp = { key: "model", label: "Waking up the model" };
      const run = { key: "run", label: "Running the model", done: false };
      // A run that was stopped must not update the stages of the next one.
      const update = (stage: PredictStage) => {
        if (abortControllerRef.current === controller) setStage(stage);
      };
      setStages([
        { ...wakeUp, done: false },
        { ...run, pending: true },
      ]);
      try {
        const [, geoJSONInputs] = await Promise.all([
          (async () => {
            await waitForModel(inferenceEndpoint, controller.signal);
            update({ ...wakeUp, done: true });
          })(),
          resolveGeoJSONInputs(
            getGeoJSONInputs(model),
            inputSources,
            bbox,
            controller.signal,
            (input, done) =>
              update({
                key: input.key,
                label: fetchStageLabel(input.label),
                done,
              }),
          ),
        ]);
        update(run);
        const imagery = getModelImagery(model, imageUri, inputImagery);
        const predictions = await runPredict(
          inferenceEndpoint,
          {
            model_uri: modelUri,
            imagery,
            bbox,
            zoom: gridZoom ?? getTileZoomForResolution(resolution),
            params: { ...params, ...geoJSONInputs },
          },
          controller.signal,
        );
        return {
          predictions,
          bbox,
          gridZoom: gridZoom ?? getTileZoomForResolution(resolution),
          modelId: model.id,
          imageUri,
          inputImagery: imagery,
          resolution,
          params,
        };
      } catch (error) {
        // A model that doesn't start stops the input fetches too.
        controller.abort();
        throw error;
      } finally {
        if (abortControllerRef.current === controller) {
          abortControllerRef.current = null;
        }
      }
    },
    onSuccess: setResult,
  });

  const cancelPrediction = useCallback(
    () => abortControllerRef.current?.abort(),
    [],
  );

  const clearPredictions = useCallback(() => {
    setResult(null);
    reset();
  }, [reset]);

  return {
    predict: mutate,
    isPredicting: isPending,
    /** What a running try-now is doing, in order; finished steps are done. */
    stages: isPending ? stages : [],
    result,
    predictions: result?.predictions ?? null,
    predictionBBox: result?.bbox ?? null,
    predictionGridZoom: result?.gridZoom ?? null,
    error: error?.message ?? null,
    restoreResult: setResult,
    clearPredictions,
    cancelPrediction,
  };
};

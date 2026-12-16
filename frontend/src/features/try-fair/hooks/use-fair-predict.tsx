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
export type PredictResult = {
  predictions: GeoJSON.FeatureCollection;
  bbox: BBOX;
  gridZoom: number;
  modelId: string;
  imageUri: string;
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
};

export const useFairPredict = (initialResult: PredictResult | null = null) => {
  const abortControllerRef = useRef<AbortController | null>(null);
  const [result, setResult] = useState(initialResult);

  useEffect(() => () => abortControllerRef.current?.abort(), []);
  const { mutate, isPending, error, reset } = useMutation<
    PredictResult,
    Error,
    PredictArgs
  >({
    mutationFn: async ({
      model,
      modelUri,
      imageUri,
      inputImagery,
      bbox,
      gridZoom,
      resolution,
      params,
    }) => {
      const inferenceEndpoint = model.assets["mlm:inference-endpoint"]?.href;
      if (!inferenceEndpoint) {
        throw new Error("Selected model is missing an inference endpoint.");
      }

      const controller = new AbortController();
      abortControllerRef.current = controller;
      try {
        await waitForModel(inferenceEndpoint, controller.signal);
        const predictions = await runPredict(
          inferenceEndpoint,
          {
            model_uri: modelUri,
            imagery: getModelImagery(model, imageUri, inputImagery),
            bbox,
            zoom: gridZoom ?? getTileZoomForResolution(resolution),
            params,
          },
          controller.signal,
        );
        return {
          predictions,
          bbox,
          gridZoom: gridZoom ?? getTileZoomForResolution(resolution),
          modelId: model.id,
          imageUri,
          resolution,
          params,
        };
      } finally {
        if (abortControllerRef.current === controller) {
          abortControllerRef.current = null;
        }
      }
    },
    onSuccess: setResult,
  });

  const clearPredictions = useCallback(() => {
    setResult(null);
    reset();
  }, [reset]);

  return {
    predict: mutate,
    isPredicting: isPending,
    result,
    predictions: result?.predictions ?? null,
    predictionBBox: result?.bbox ?? null,
    predictionGridZoom: result?.gridZoom ?? null,
    error: error?.message ?? null,
    restoreResult: setResult,
    clearPredictions,
    cancelPrediction: () => abortControllerRef.current?.abort(),
  };
};

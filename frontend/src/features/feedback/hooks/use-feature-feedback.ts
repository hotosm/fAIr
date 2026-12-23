import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  FEEDBACK_RECORDS_QUERY_KEY,
  getFeedbackRecordsQueryOptions,
} from "@/features/feedback/api/factory";
import type {
  FeedbackConfig,
  FeedbackRecord,
} from "@/features/feedback/api/feedback";
import {
  useBulkFeatureFeedback,
  useCreateFeatureFeedback,
  useDeleteFeatureFeedback,
  useUpdateFeatureFeedback,
} from "@/features/feedback/hooks/use-feedback-api";
import {
  FeatureVerdict,
  FeedbackAction,
  type FeatureVerdicts,
} from "@/features/feedback/types";
import {
  collectFeaturesByVerdict,
  matchRecordsToFeatures,
} from "@/features/feedback/utils/feature-feedback";
import type { BBOX } from "@/types";
import { showErrorToast } from "@/utils";

/** The prediction run the marks belong to. */
export type FeatureFeedbackContext = {
  stacId: string;
  bbox: BBOX;
  userId: number;
  config?: FeedbackConfig;
  /** Set for a map request: its marks are kept apart from try-now's. */
  predictionId?: number;
  /** The property predicted classes are read from; each mark keeps its value. */
  classProperty?: string;
};

const VERDICT_TO_ACTION = {
  [FeatureVerdict.VALID]: FeedbackAction.ACCEPT,
  [FeatureVerdict.INVALID]: FeedbackAction.REJECT,
};

const ACTION_TO_VERDICT = {
  [FeedbackAction.ACCEPT]: FeatureVerdict.VALID,
  [FeedbackAction.REJECT]: FeatureVerdict.INVALID,
};

/** Matches BULK_MAX_MARKS in backend/feedback/serializers.py. */
const BULK_MAX_MARKS = 500;

const markConfig = (context: FeatureFeedbackContext) =>
  context.predictionId === undefined
    ? context.config
    : { ...context.config, prediction_id: context.predictionId };

const featureConfig = (
  context: FeatureFeedbackContext,
  feature: GeoJSON.Feature | undefined,
) =>
  context.classProperty === undefined
    ? markConfig(context)
    : {
        ...markConfig(context),
        [context.classProperty]:
          feature?.properties?.[context.classProperty] ?? null,
      };

/**
 * 👍/👎 marks on predicted features.
 *
 * The backend is the source of truth: the user's saved feedback for this
 * run is fetched and matched to the predicted features by geometry. That
 * gives each feature its colour and the saved record to update or delete.
 *
 * A click saves straight away (create, change or delete the record), then
 * refetches the saved list. While that happens, `saving` shows the new mark
 * so the map responds immediately. One save runs at a time.
 */
export const useFeatureFeedback = (
  predictions: GeoJSON.FeatureCollection | null,
  context: FeatureFeedbackContext | null,
) => {
  const queryClient = useQueryClient();
  const { mutateAsync: createFeedback } = useCreateFeatureFeedback();
  const { mutateAsync: updateFeedback } = useUpdateFeatureFeedback();
  const { mutateAsync: deleteFeedback } = useDeleteFeatureFeedback();
  const { mutateAsync: bulkFeedback } = useBulkFeatureFeedback();

  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [saving, setSaving] = useState<{
    ids: number[];
    verdict: FeatureVerdict | undefined;
  } | null>(null);

  // A new prediction run starts with nothing selected.
  useEffect(() => {
    setSelectedIds([]);
    setSaving(null);
  }, [predictions]);

  // The selection is locked while its marks save.
  const select = useCallback(
    (id: number | null) => {
      if (!saving) setSelectedIds(id === null ? [] : [id]);
    },
    [saving],
  );
  /** Adds features to the selection; with `toggle`, a selected one is removed. */
  const addToSelection = useCallback(
    (ids: number[], toggle = false) => {
      if (saving) return;
      setSelectedIds((current) => {
        if (toggle && ids.length === 1 && current.includes(ids[0])) {
          return current.filter((id) => id !== ids[0]);
        }
        return [...new Set([...current, ...ids])];
      });
    },
    [saving],
  );

  // Stable, so select re-runs only on new data; try-now drops map-request marks.
  const predictionId = context?.predictionId;
  const keepRunMarks = useCallback(
    (saved: FeedbackRecord[]) =>
      saved.filter(
        (record) => record.properties.config?.prediction_id === predictionId,
      ),
    [predictionId],
  );

  // 1. The user's saved feedback for this run.
  const { data: records = [] } = useQuery({
    ...getFeedbackRecordsQueryOptions(
      context?.stacId ?? "",
      context?.bbox ?? [0, 0, 0, 0],
      context?.userId ?? 0,
      context?.predictionId,
    ),
    enabled: context !== null,
    select: keepRunMarks,
  });

  // 2. Which predicted feature each saved record belongs to.
  const recordByFeature = useMemo(
    () => matchRecordsToFeatures(predictions, records),
    [predictions, records],
  );

  // 3. The marks to draw: saved ones, plus the one being saved right now.
  const verdicts = useMemo<FeatureVerdicts>(() => {
    const next: FeatureVerdicts = {};
    recordByFeature.forEach((record, id) => {
      next[id] = ACTION_TO_VERDICT[record.properties.action];
    });
    for (const id of saving?.ids ?? []) {
      if (saving?.verdict) next[id] = saving.verdict;
      else delete next[id];
    }
    return next;
  }, [recordByFeature, saving]);

  /** 👍/👎 on a feature. Choosing the active one again clears it. */
  const toggleVerdict = async (id: number, verdict: FeatureVerdict) => {
    const geometry = predictions?.features[id]?.geometry;
    if (!context || !geometry || saving) return;

    const next = verdicts[id] === verdict ? undefined : verdict;
    const recordId = recordByFeature.get(id)?.properties.id;
    setSaving({ ids: [id], verdict: next });

    try {
      if (!next) {
        if (recordId !== undefined) await deleteFeedback({ id: recordId });
      } else if (recordId !== undefined) {
        await updateFeedback({ id: recordId, action: VERDICT_TO_ACTION[next] });
      } else {
        await createFeedback({
          stacId: context.stacId,
          geometry,
          action: VERDICT_TO_ACTION[next],
          config: featureConfig(context, predictions?.features[id]),
        });
      }
      // Wait for the refreshed list so the mark doesn't flicker back.
      await queryClient.invalidateQueries({
        queryKey: [FEEDBACK_RECORDS_QUERY_KEY],
      });
    } catch (error) {
      showErrorToast(error);
    } finally {
      setSaving(null);
    }
  };

  /** Marks every selected feature; one feature keeps the toggle. */
  const markSelected = async (verdict: FeatureVerdict) => {
    if (selectedIds.length === 1) return toggleVerdict(selectedIds[0], verdict);
    if (!context || saving) return;

    const pending = selectedIds.filter((id) => verdicts[id] !== verdict);
    // A bulk request has one config, so new marks are sent per shown class.
    const batches = new Map<
      string,
      { config?: FeedbackConfig; ids: number[]; geometries: GeoJSON.Geometry[] }
    >();
    const batchFor = (config?: FeedbackConfig) => {
      const key = JSON.stringify(config ?? {});
      if (!batches.has(key))
        batches.set(key, { config, ids: [], geometries: [] });
      return batches.get(key)!;
    };
    for (const id of pending) {
      const recordId = recordByFeature.get(id)?.properties.id;
      const feature = predictions?.features[id];
      if (recordId !== undefined)
        batchFor(markConfig(context)).ids.push(recordId);
      else if (feature?.geometry) {
        batchFor(featureConfig(context, feature)).geometries.push(
          feature.geometry,
        );
      }
    }
    if (batches.size === 0) return;
    setSaving({ ids: pending, verdict });

    try {
      for (const { config, ids, geometries } of batches.values()) {
        for (
          let start = 0;
          start < ids.length + geometries.length;
          start += BULK_MAX_MARKS
        ) {
          const end = start + BULK_MAX_MARKS;
          await bulkFeedback({
            stacId: context.stacId,
            action: VERDICT_TO_ACTION[verdict],
            config,
            ids: ids.slice(start, end),
            geometries: geometries.slice(
              Math.max(0, start - ids.length),
              Math.max(0, end - ids.length),
            ),
          });
        }
      }
      setSelectedIds([]);
    } catch (error) {
      showErrorToast(error);
    } finally {
      // Also after a failed chunk, so a retry skips the chunks already saved.
      await queryClient.invalidateQueries({
        queryKey: [FEEDBACK_RECORDS_QUERY_KEY],
      });
      setSaving(null);
    }
  };

  const validFeatures = useMemo(
    () => collectFeaturesByVerdict(predictions, verdicts, FeatureVerdict.VALID),
    [predictions, verdicts],
  );
  const invalidFeatures = useMemo(
    () =>
      collectFeaturesByVerdict(predictions, verdicts, FeatureVerdict.INVALID),
    [predictions, verdicts],
  );

  return {
    verdicts,
    selectedIds,
    select,
    addToSelection,
    toggleVerdict,
    markSelected,
    isSaving: saving !== null,
    validFeatures,
    invalidFeatures,
  };
};

export type FeatureFeedbackState = ReturnType<typeof useFeatureFeedback>;

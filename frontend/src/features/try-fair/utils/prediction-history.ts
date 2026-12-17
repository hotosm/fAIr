import { getResolutionForZoom } from "@/features/try-fair/utils/common";
import type {
  MappingSnapshot,
  PredictionHistoryEntry,
  SavedUserState,
} from "@/features/try-fair/api/user-state";

/** Oldest first, so viewing an entry never changes its eviction order. */
export function appendPrediction(
  history: PredictionHistoryEntry[],
  entry: PredictionHistoryEntry,
  limit: number,
): PredictionHistoryEntry[] {
  return [...history, entry].slice(-limit);
}

/** Entries whose result fits `maxResultLength` characters of JSON, so the saved project stays under the server limit. */
export function savableHistory(
  history: PredictionHistoryEntry[],
  maxResultLength: number,
): PredictionHistoryEntry[] {
  return history.filter(
    (entry) =>
      JSON.stringify(entry.snapshot.prediction_result ?? null).length <=
      maxResultLength,
  );
}

export function getSavedPrediction(project: SavedUserState | undefined) {
  const state = project?.state;
  if (state?.active_prediction_id !== undefined) {
    return (
      state.prediction_history?.find(
        (entry) => entry.id === state.active_prediction_id,
      )?.snapshot.prediction_result ?? null
    );
  }
  return state?.prediction_result ?? null;
}

/**
 * Confidence has its own control; keeping it in overrides would lock that control.
 * `zoom` is the zoom the prediction ran at, which wins over a saved preset name.
 */
export function getHistoryUrlParams(
  urlParams: MappingSnapshot["url_params"],
  { confidence_threshold, ...overrides }: MappingSnapshot["params"],
  zoom: number,
): MappingSnapshot["url_params"] {
  return {
    ...urlParams,
    resolution: String(getResolutionForZoom(zoom)),
    confidence:
      typeof confidence_threshold === "number"
        ? confidence_threshold
        : urlParams.confidence,
    params: overrides,
    // A saved entry can lack the key.
    inputImagery: urlParams.inputImagery ?? null,
    inputSources: urlParams.inputSources ?? null,
    chooseLocation: false,
  };
}

export function limitProjectHistory(
  project: SavedUserState,
  limit: number,
): SavedUserState {
  const history = project.state.prediction_history;
  if (!history || history.length <= limit) return project;
  const retained = history.slice(-limit);
  const activeId = project.state.active_prediction_id;
  const activeWasRemoved =
    activeId && !retained.some((entry) => entry.id === activeId);
  const latest = retained[retained.length - 1];
  return {
    ...project,
    state: {
      ...(activeWasRemoved ? latest.snapshot : project.state),
      prediction_result: undefined,
      prediction_history: retained,
      active_prediction_id: activeWasRemoved ? latest.id : activeId,
    },
  };
}

export function restorePredictionHistory(
  project: SavedUserState | undefined,
  limit: number,
): PredictionHistoryEntry[] {
  if (!project) return [];
  const state = project.state;
  if (state.prediction_history) return state.prediction_history.slice(-limit);
  if (!state.prediction_result || !state.url_params) return [];
  return [
    {
      id: `legacy-${project.pid}`,
      created_at: project.timestamp,
      snapshot: {
        type: "mapping",
        name: state.name,
        category: state.category ?? state.url_params.feature,
        model: state.model,
        imagery: state.imagery,
        bbox: state.prediction_result.bbox,
        zoom: state.prediction_result.gridZoom,
        params: state.prediction_result.params,
        url_params: state.url_params,
        prediction_result: state.prediction_result,
      },
    },
  ];
}

/** Another result can be compared with the active one when it maps the same feature in an overlapping area. */
export function canCompare(
  entry: PredictionHistoryEntry,
  active: PredictionHistoryEntry | undefined,
): boolean {
  if (
    !active ||
    entry.id === active.id ||
    entry.snapshot.category !== active.snapshot.category
  )
    return false;
  const [west, south, east, north] = entry.snapshot.prediction_result.bbox;
  const [activeWest, activeSouth, activeEast, activeNorth] =
    active.snapshot.prediction_result.bbox;
  return (
    west < activeEast &&
    activeWest < east &&
    south < activeNorth &&
    activeSouth < north
  );
}

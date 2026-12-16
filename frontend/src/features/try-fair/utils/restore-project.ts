import { ModelType } from "@/enums";
import type { SavedUserState } from "@/features/try-fair/api/user-state";
import { TRY_FAIR_PARAM_DEFAULTS } from "@/features/try-fair/hooks/use-try-fair-params";
import { getResolutionForZoom } from "./common";
import { getTileServerTypeFromURL } from "@/utils/regex-utils";

/** Older saved activities lack url_params; restore their model and imagery too. */
export const getProjectSearchParams = ({ state }: SavedUserState) => {
  const values = {
    ...TRY_FAIR_PARAM_DEFAULTS,
    model: state.model.id,
    selectedModelId: state.model.id,
    feature: state.category ?? TRY_FAIR_PARAM_DEFAULTS.feature,
    mode: ModelType.IMAGERY,
    resolution: TRY_FAIR_PARAM_DEFAULTS.resolution,
    confidence:
      typeof state.params?.confidence_threshold === "number"
        ? state.params.confidence_threshold
        : TRY_FAIR_PARAM_DEFAULTS.confidence,
    imagery: state.imagery.url,
    imageryType: getTileServerTypeFromURL(state.imagery.url),
    oamItem: null,
    chooseLocation: false,
    params: Object.fromEntries(
      Object.entries(state.params ?? {}).filter(
        ([key]) => key !== "confidence_threshold",
      ),
    ),
    ...state.url_params,
    // The saved zoom wins over a saved preset name, whose zoom can change between releases.
    ...(typeof state.zoom === "number" && {
      resolution: String(getResolutionForZoom(state.zoom)),
    }),
  };
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) {
    if (value === null) continue;
    search.set(
      key,
      key === "params" || key === "inputImagery"
        ? JSON.stringify(value)
        : String(value),
    );
  }
  return search;
};

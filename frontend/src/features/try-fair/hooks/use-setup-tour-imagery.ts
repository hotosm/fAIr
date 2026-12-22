import { useEffect } from "react";
import type { ImagerySelection } from "@/features/try-fair/types/imagery-types";
import { tourStepId, useTourStore } from "@/features/try-fair/utils/tour-store";

/** Stages the imagery on screen when the Setup tour starts without any, so a first-time user can reach Map. */
export const useSetupTourImagery = (
  onScreen: ImagerySelection | null,
  staged: ImagerySelection | null,
  applied: ImagerySelection | null,
  stage: (selection: ImagerySelection) => void,
) => {
  const stepId = useTourStore((state) => tourStepId(state.path, state.step));
  useEffect(() => {
    if (stepId === "feature" && !staged && !applied && onScreen) {
      stage(onScreen);
    }
  }, [stepId, onScreen]);
};

/** No imagery change is waiting for Apply: imagery is applied and anything staged has the same tile URL. */
export const isSetupApplied = (
  applied: ImagerySelection | null,
  staged: ImagerySelection | null,
) => applied !== null && (!staged || staged.tileUrl === applied.tileUrl);

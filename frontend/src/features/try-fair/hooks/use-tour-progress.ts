import { useEffect, useRef } from "react";
import { tourStepId, useTourStore } from "@/features/try-fair/utils/tour-store";

type TourProgress = {
  modelId: string | null;
  isPickerOpen: boolean;
  /** The finished run on the map, or null while there is none or one is running. */
  results: GeoJSON.FeatureCollection | null;
  /** Features marked valid or invalid, including any still saving. */
  marks: number;
  isSavingMarks: boolean;
};

/** Moves the tour on when the user does a step: picks a model, finishes a run, saves a mark. */
export const useTourProgress = ({
  modelId,
  isPickerOpen,
  results,
  marks,
  isSavingMarks,
}: TourProgress) => {
  const step = useTourStore((state) => state.step);
  const stepId = useTourStore((state) => tourStepId(state.path, state.step));
  const next = useTourStore((state) => state.next);
  const close = useTourStore((state) => state.close);
  const isSetup = useTourStore((state) => state.path === "setup");
  // What the page showed when the step opened; only a change from it counts.
  const atStepOpen = useRef({ modelId, isPickerOpen, results });
  useEffect(() => {
    atStepOpen.current = { modelId, isPickerOpen, results };
  }, [step]);
  // Marks saved before, e.g. loaded for a sample run again, don't count:
  // only a save the user starts during the step does, once it succeeds.
  const savedMarks = useRef(marks);
  const marksBeforeSave = useRef<number | null>(null);
  useEffect(() => {
    if (isSavingMarks) {
      if (stepId === "check") marksBeforeSave.current ??= savedMarks.current;
      return;
    }
    const before = marksBeforeSave.current;
    marksBeforeSave.current = null;
    savedMarks.current = marks;
    if (stepId === "check" && before !== null && marks > before) next();
  }, [stepId, marks, isSavingMarks, next]);
  useEffect(() => {
    const before = atStepOpen.current;
    if (
      // A new pick, or closing the picker on the model it opened with.
      (stepId === "pick" &&
        modelId !== null &&
        !isPickerOpen &&
        (modelId !== before.modelId || before.isPickerOpen)) ||
      (stepId === "map" && results !== null && results !== before.results)
    ) {
      next();
    }
  }, [stepId, modelId, isPickerOpen, results, next]);
  // The Setup steps point inside the picker; closed without Apply, they have nothing left to show.
  useEffect(() => {
    if (
      isSetup &&
      !isPickerOpen &&
      (stepId === "feature" || stepId === "imagery" || stepId === "apply")
    ) {
      close();
    }
  }, [isSetup, stepId, isPickerOpen, close]);
};

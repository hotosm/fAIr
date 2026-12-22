import { create } from "zustand";
import { persist } from "zustand/middleware";
import { TRY_FAIR_TOUR_LOCAL_STORAGE_KEY } from "@/config";

/** Where the tour starts: the samples, the Setup tab or the Advanced sidebar. */
export type TourPath = "samples" | "setup" | "advanced";

const TOUR_STEPS = {
  samples: ["pick", "map", "check", "larger-area"],
  setup: ["feature", "imagery", "apply", "map", "check", "larger-area"],
  advanced: ["pick", "imagery", "map", "check", "larger-area"],
} as const;

type TourStepId = (typeof TOUR_STEPS)[TourPath][number];

/** The step on screen, or null when the tour isn't running. */
export const tourStepId = (
  path: TourPath,
  step: number | null,
): TourStepId | null => (step === null ? null : TOUR_STEPS[path][step]);

type TourState = {
  /** The welcome offer was answered, so it doesn't show again. */
  welcomed: boolean;
  /** The open step, from 0, or null when the tour isn't running. */
  step: number | null;
  path: TourPath;
  start: (path: TourPath) => void;
  close: () => void;
  next: () => void;
  back: () => void;
};

/** The Start Mapping tour. Only the answer to the welcome offer is kept between visits. */
export const useTourStore = create<TourState>()(
  persist(
    (set) => ({
      welcomed: false,
      step: null,
      path: "samples",
      start: (path) => set({ welcomed: true, step: 0, path }),
      close: () => set({ welcomed: true, step: null }),
      next: () =>
        set(({ step, path }) => ({
          step:
            step === null || step + 1 >= TOUR_STEPS[path].length
              ? null
              : step + 1,
        })),
      back: () => set(({ step }) => ({ step: step ? step - 1 : step })),
    }),
    {
      name: TRY_FAIR_TOUR_LOCAL_STORAGE_KEY,
      partialize: ({ welcomed }) => ({ welcomed }),
    },
  ),
);

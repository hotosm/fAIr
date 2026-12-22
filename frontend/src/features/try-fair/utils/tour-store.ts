import { create } from "zustand";
import { persist } from "zustand/middleware";
import { TRY_FAIR_TOUR_LOCAL_STORAGE_KEY } from "@/config";

export const TOUR_STEP_COUNT = 4;

type TourState = {
  /** The welcome offer was answered, so it doesn't show again. */
  welcomed: boolean;
  /** The open step, from 0, or null when the tour isn't running. */
  step: number | null;
  start: () => void;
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
      start: () => set({ welcomed: true, step: 0 }),
      close: () => set({ welcomed: true, step: null }),
      next: () =>
        set(({ step }) => ({
          step: step === null || step + 1 >= TOUR_STEP_COUNT ? null : step + 1,
        })),
      back: () => set(({ step }) => ({ step: step ? step - 1 : step })),
    }),
    {
      name: TRY_FAIR_TOUR_LOCAL_STORAGE_KEY,
      partialize: ({ welcomed }) => ({ welcomed }),
    },
  ),
);

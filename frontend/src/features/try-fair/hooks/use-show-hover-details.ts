import { create } from "zustand";
import { persist } from "zustand/middleware";
import { TRY_FAIR_HOVER_DETAILS_LOCAL_STORAGE_KEY } from "@/config";

type HoverDetailsState = { showHoverDetails: boolean };

const useHoverDetailsStore = create<HoverDetailsState>()(
  persist((): HoverDetailsState => ({ showHoverDetails: true }), {
    name: TRY_FAIR_HOVER_DETAILS_LOCAL_STORAGE_KEY,
  }),
);

/** Whether hovering a prediction shows its details, a display choice kept in this browser. */
export const useShowHoverDetails = () =>
  useHoverDetailsStore((state) => state.showHoverDetails);

export const setShowHoverDetails = (show: boolean) =>
  useHoverDetailsStore.setState({ showHoverDetails: show });

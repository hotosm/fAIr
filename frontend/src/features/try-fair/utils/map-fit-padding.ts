import { MAP_BOTTOM_SHEET_COLLAPSED_FRACTION } from "@/components/ui/drawer/map-bottom-sheet";

const PADDING = 40;
const PHONE_TOOLBAR_HEIGHT = 48;
const PHONE_CONTROLS_WIDTH = 46;

/** Fit padding that keeps the grid clear of the phone toolbar, map controls and settings sheet. */
export const mapFitPadding = (isSmallViewport: boolean) =>
  isSmallViewport
    ? {
        top: PHONE_TOOLBAR_HEIGHT + PADDING / 2,
        right: PHONE_CONTROLS_WIDTH + PADDING / 2,
        bottom:
          window.innerHeight * MAP_BOTTOM_SHEET_COLLAPSED_FRACTION +
          PADDING / 2,
        left: PHONE_CONTROLS_WIDTH + PADDING / 2,
      }
    : PADDING;

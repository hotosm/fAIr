import { MAP_BOTTOM_SHEET_COLLAPSED_FRACTION } from "@/components/ui/drawer/map-bottom-sheet";

const PADDING = 40;
const PHONE_TOOLBAR_HEIGHT = 48;
const PHONE_CONTROLS_WIDTH = 46;
// The desktop settings panel: `left-4` plus `w-[300px]` in the Try fAIr route.
const DESKTOP_PANEL_RIGHT_EDGE = 16 + 300;
const DESKTOP_CONTROLS_WIDTH = 44;

/** Fit padding that keeps the grid clear of the phone toolbar, map controls, settings sheet and desktop panel. */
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
    : {
        top: PADDING,
        right: DESKTOP_CONTROLS_WIDTH + PADDING / 2,
        bottom: PADDING,
        left: DESKTOP_PANEL_RIGHT_EDGE + PADDING,
      };

import type { Map } from "maplibre-gl";
import { useEffect } from "react";

/** Scrolling over the map moves the page, and zooms the map with Ctrl (Cmd on macOS) or in full screen. */
export const usePageScrollOverMap = (map: Map | null) => {
  useEffect(() => {
    if (!map) return;
    const update = () =>
      document.fullscreenElement
        ? map.cooperativeGestures.disable()
        : map.cooperativeGestures.enable();
    update();
    document.addEventListener("fullscreenchange", update);
    return () => document.removeEventListener("fullscreenchange", update);
  }, [map]);
};

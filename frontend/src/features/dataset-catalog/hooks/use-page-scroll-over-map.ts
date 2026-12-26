import type { Map } from "maplibre-gl";
import { useEffect } from "react";

/** On touch screens one finger scrolls the page and two move the map, except in full screen. */
export const usePageScrollOverMap = (map: Map | null) => {
  useEffect(() => {
    if (!map) return;
    const update = () =>
      window.matchMedia("(pointer: coarse)").matches &&
      !document.fullscreenElement
        ? map.cooperativeGestures.enable()
        : map.cooperativeGestures.disable();
    update();
    document.addEventListener("fullscreenchange", update);
    return () => document.removeEventListener("fullscreenchange", update);
  }, [map]);
};

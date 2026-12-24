import { RefObject, useEffect, useState } from "react";

// The side panel's top and bottom insets (top-4, max-h-[calc(100%-2rem)]) and its gap-3 above the card.
const PANEL_INSETS_PX = 32;
const CARD_GAP_PX = 12;

/** True when the side panel can't fit the Results card under its first child, the sidebar. */
export const useResultsBesideLegend = (
  mapWrapperRef: RefObject<HTMLElement | null>,
  sidePanel: HTMLElement | null,
  resultsCard: HTMLElement | null,
) => {
  const [besideLegend, setBesideLegend] = useState(false);
  useEffect(() => {
    const wrapper = mapWrapperRef.current;
    const sidebar = sidePanel?.firstElementChild as HTMLElement | null;
    if (!sidebar || !resultsCard || !wrapper) return;
    const observer = new ResizeObserver(() =>
      setBesideLegend(
        sidebar.offsetHeight + CARD_GAP_PX + resultsCard.offsetHeight >
          wrapper.clientHeight - PANEL_INSETS_PX,
      ),
    );
    [sidebar, resultsCard, wrapper].forEach((element) =>
      observer.observe(element),
    );
    return () => observer.disconnect();
  }, [mapWrapperRef, sidePanel, resultsCard]);
  return besideLegend;
};

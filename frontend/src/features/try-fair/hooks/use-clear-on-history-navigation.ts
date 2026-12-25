import { useEffect } from "react";

/** Browser Back or Forward here returns to another model pick, so any run and the shown result are dropped. */
export const useClearOnHistoryNavigation = (clearResults: () => void) => {
  useEffect(() => {
    window.addEventListener("popstate", clearResults);
    return () => window.removeEventListener("popstate", clearResults);
  }, [clearResults]);
};

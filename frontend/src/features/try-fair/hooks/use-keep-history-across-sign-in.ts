import { useAuth } from "@/app/providers/auth-provider";
import type { PredictionHistoryEntry } from "@/features/try-fair/api/user-state";
import { keepHistoryInTab } from "@/features/try-fair/utils/prediction-history";
import { useEffect, useRef } from "react";

/** Keeps signed-out results in the tab when the page is left, e.g. to sign in. */
export function useKeepHistoryAcrossSignIn(
  predictionHistory: PredictionHistoryEntry[],
  activePredictionId: string | null,
  isSavedProject: boolean,
): void {
  const { isAuthenticated, isAuthLoading } = useAuth();
  const latest = useRef({ predictionHistory, activePredictionId });
  latest.current = { predictionHistory, activePredictionId };
  const wasSignedIn = useRef(false);
  useEffect(() => {
    if (isAuthenticated) {
      // Keeps an account's results out of the tab after logout or session expiry.
      wasSignedIn.current = true;
      return;
    }
    if (isAuthLoading || isSavedProject || wasSignedIn.current) return;
    const keep = () => {
      const { predictionHistory, activePredictionId } = latest.current;
      if (predictionHistory.length > 0) {
        keepHistoryInTab(
          predictionHistory,
          activePredictionId,
          window.location.pathname + window.location.search,
        );
      }
    };
    window.addEventListener("pagehide", keep);
    return () => window.removeEventListener("pagehide", keep);
  }, [isAuthenticated, isAuthLoading, isSavedProject]);
}

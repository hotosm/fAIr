import { useAuth } from "@/app/providers/auth-provider";
import { HANKO_URL } from "@/config";
import { getDownloadData } from "@/features/try-fair/components/start-mapping/export-map-results";
import { useStartMappingStore } from "@/features/try-fair/utils/start-mapping-store";
import { useTourStore } from "@/features/try-fair/utils/tour-store";
import { geoJSONDowloader } from "@/utils";

/**
 * The try fAIr page actions: map a large area, download,
 * share and prediction history. Shared by the desktop header buttons and
 * the mobile "Menu" on the map so both behave the same.
 */
export const useTryFairActions = () => {
  const { isAuthenticated } = useAuth();
  const {
    setDownloadType,
    setShowShareModal,
    showPredictionHistory,
    setShowPredictionHistory,
    predictions,
    outputType,
    predictionBBox,
    predictionGridZoom,
  } = useStartMappingStore();

  const hasPredictions = Boolean(predictions?.features?.length);

  const downloadResults = () => {
    if (!predictions) return;
    geoJSONDowloader(
      getDownloadData(
        predictions,
        outputType,
        predictionBBox,
        predictionGridZoom,
      ),
      `fair-predictions-${outputType.toLowerCase()}`,
    );
  };

  /** Mapping a large area needs an account, so signed-out users sign in first. */
  const mapLargeArea = () => {
    // The tour's last step points here; it ends as the request or sign-in opens.
    useTourStore.getState().close();
    if (!isAuthenticated) {
      window.location.href = `${HANKO_URL}/app?return_to=${encodeURIComponent(window.location.href)}`;
      return;
    }
    setDownloadType("large-area");
  };

  return {
    isAuthenticated,
    hasPredictions,
    showPredictionHistory,
    downloadResults,
    mapLargeArea,
    share: () => setShowShareModal(true),
    togglePredictionHistory: () =>
      setShowPredictionHistory(!showPredictionHistory),
  };
};

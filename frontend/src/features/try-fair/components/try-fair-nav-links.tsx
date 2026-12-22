import { MAP_LARGE_AREA_MAX_SIZE_SQKM } from "@/config";
import { CloudDownloadIcon } from "@/components/ui/icons";
import { ShareIcon } from "@/components/ui/icons/share-icon";
import { ToolTip } from "@/components/ui/tooltip";
import { PredictionHistoryButton } from "@/features/try-fair/components/prediction-history-button";
import { useTryFairActions } from "@/features/try-fair/hooks/use-try-fair-actions";

/** Desktop header actions. On phones the same actions live in the map "Menu". */
export const StartMappingNavlinks: React.FC = () => {
  const {
    isAuthenticated,
    hasPredictions,
    downloadResults,
    mapLargeArea,
    share,
  } = useTryFairActions();

  return (
    <div className="hidden shrink-0 items-center gap-4 lg:flex">
      {/* Help — text link */}
      <PredictionHistoryButton />
      {/* Download — icon button */}
      <ToolTip
        content={
          hasPredictions
            ? "Download results"
            : "Select Map first to get results."
        }
      >
        <button
          disabled={!hasPredictions}
          aria-label="Download results"
          data-tour="download"
          type="button"
          onClick={downloadResults}
          className="flex items-center enabled:hover:text-gray-900 transition-colors text-inherit font-inherit cursor-pointer disabled:text-gray-400 disabled:opacity-50 disabled:cursor-not-allowed"
        >
          <CloudDownloadIcon className="size-6" />
        </button>
      </ToolTip>
      {/* Share — icon button */}
      <ToolTip content="Share">
        <button
          type="button"
          aria-label="Share"
          onClick={share}
          className="flex items-center hover:text-gray-900 transition-colors text-inherit font-inherit cursor-pointer"
        >
          <ShareIcon className="size-6" />
        </button>
      </ToolTip>

      <ToolTip
        content={
          isAuthenticated
            ? `Map an area up to ${MAP_LARGE_AREA_MAX_SIZE_SQKM.toLocaleString()} km² in the background.`
            : "Sign in to request a larger area"
        }
      >
        <button
          type="button"
          onClick={mapLargeArea}
          data-tour="larger-area"
          className={`${isAuthenticated ? "bg-grey" : "bg-dark"} text-xs px-3 flex shrink-0 items-center whitespace-nowrap text-white !w-fit !h-8 md:min-w-fit !rounded-md min-w-[7.5rem]`}
          aria-label={isAuthenticated ? "Request larger area" : "Sign in"}
        >
          {isAuthenticated ? "Request larger area" : "Sign in"}
        </button>
      </ToolTip>
    </div>
  );
};

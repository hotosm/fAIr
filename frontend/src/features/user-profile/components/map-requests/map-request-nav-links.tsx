import { useState } from "react";
import { useAuth } from "@/app/providers/auth-provider";
import { GlobeIcon } from "@/components/ui/icons/globe-icon";
import { ShareIcon } from "@/components/ui/icons/share-icon";
import { ToolTip } from "@/components/ui/tooltip";
import {
  PublishDialog,
  PublishIcon,
} from "@/features/dataset-catalog/components/publish-box";
import MappingMode from "@/features/try-fair/components/mapping-mode";
import { MapActionsMenu } from "@/features/try-fair/components/mobile/mobile-map-toolbar";
import { useTryFairParams } from "@/features/try-fair/hooks/use-try-fair-params";
import { useStartMappingStore } from "@/features/try-fair/utils/start-mapping-store";
import type { TOfflinePrediction } from "@/types";

const ICON_BUTTON =
  "flex items-center hover:text-gray-900 transition-colors text-inherit font-inherit cursor-pointer";

export const mapRequestShareNote = (prediction?: TOfflinePrediction) =>
  prediction?.visibility === "public"
    ? "Anyone with this link can view these results."
    : "Only the owner and fAIr admins can open this link until the result is published.";

const useCanPublish = (prediction?: TOfflinePrediction) => {
  const { isAuthenticated, user } = useAuth();
  const { mappingMode } = useTryFairParams();
  return (
    !!prediction?.results_ready &&
    isAuthenticated &&
    mappingMode === "advanced" &&
    (user.is_staff || user.osm_id === prediction.user.osm_id)
  );
};

/** Share and Publish on a map request result, styled as the Start Mapping header actions. */
export const MapRequestNavLinks = ({
  prediction,
}: {
  prediction?: TOfflinePrediction;
}) => {
  const setShowShareModal = useStartMappingStore(
    (state) => state.setShowShareModal,
  );
  const canPublish = useCanPublish(prediction);
  const isPublished = prediction?.visibility === "public";
  const [isPublishOpen, setPublishOpen] = useState(false);

  return (
    <div className="hidden shrink-0 items-center gap-4 md:flex">
      <ToolTip content="Share">
        <button
          type="button"
          aria-label="Share"
          onClick={() => setShowShareModal(true)}
          className={ICON_BUTTON}
        >
          <ShareIcon className="size-6" />
        </button>
      </ToolTip>
      {canPublish && (
        <ToolTip content={isPublished ? "Published" : "Publish to Datasets"}>
          <button
            type="button"
            aria-label={isPublished ? "Published" : "Publish"}
            onClick={() => setPublishOpen(true)}
            className={ICON_BUTTON}
          >
            <PublishIcon published={isPublished} />
          </button>
        </ToolTip>
      )}
      {canPublish && prediction && (
        <PublishDialog
          isOpened={isPublishOpen}
          onClose={() => setPublishOpen(false)}
          prediction={prediction}
          showLink
        />
      )}
    </div>
  );
};

/** The same actions in the Start Mapping "Menu" chip, for phones. */
export const MapRequestMapMenu = ({
  prediction,
}: {
  prediction: TOfflinePrediction;
}) => {
  const setShowShareModal = useStartMappingStore(
    (state) => state.setShowShareModal,
  );
  const { isAuthenticated } = useAuth();
  const canPublish = useCanPublish(prediction);
  const [isPublishOpen, setPublishOpen] = useState(false);
  return (
    <>
      {/* The dialog stays outside this raised layer, or the bottom sheet covers it. */}
      <div className="absolute left-3 top-3 z-10 flex items-center gap-2">
        {isAuthenticated && (
          <div className="sm:hidden">
            <MappingMode variant="chip" />
          </div>
        )}
        <MapActionsMenu
          actions={[
            {
              label: "Share",
              Icon: ShareIcon,
              onClick: () => setShowShareModal(true),
            },
            ...(canPublish
              ? [
                  {
                    label:
                      prediction.visibility === "public"
                        ? "Published"
                        : "Publish",
                    Icon: GlobeIcon,
                    onClick: () => setPublishOpen(true),
                  },
                ]
              : []),
          ]}
        />
      </div>
      {canPublish && (
        <PublishDialog
          isOpened={isPublishOpen}
          onClose={() => setPublishOpen(false)}
          prediction={prediction}
          showLink
        />
      )}
    </>
  );
};

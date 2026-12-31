import { useState } from "react";
import { UploadIcon } from "@/components/ui/icons";
import { GlobeIcon } from "@/components/ui/icons/globe-icon";
import {
  usePin,
  usePublishToHuggingFace,
} from "@/features/dataset-catalog/api/catalog";
import { Switch } from "@/components/ui/form";
import { HeaderMenu } from "@/features/dataset-catalog/components/detail-parts";
import { LicenseSelect } from "@/features/dataset-catalog/components/license-select";
import {
  PublishDatasetDialog,
  PublishDialog,
} from "@/features/dataset-catalog/components/publish-box";
import type {
  CatalogEntry,
  PredictionRow,
} from "@/features/dataset-catalog/types";
import { showSuccessToast } from "@/utils";

const ACTION =
  "flex min-h-11 items-center gap-2 rounded-md px-3 text-sm font-medium text-dark hover:bg-off-white disabled:opacity-50";

const HuggingFaceForm = ({
  datasetId,
  needsImageryLicense,
  isLoadingLicense,
  onStarted,
}: {
  datasetId: number;
  needsImageryLicense: boolean;
  isLoadingLicense: boolean;
  onStarted: () => void;
}) => {
  const publish = usePublishToHuggingFace(datasetId);
  const [imageryLicense, setImageryLicense] = useState("");
  return (
    <>
      {needsImageryLicense && (
        <div className="px-3 pb-1 pt-3">
          <LicenseSelect
            label="Imagery license"
            value={imageryLicense}
            onChange={setImageryLicense}
          />
        </div>
      )}
      <button
        type="button"
        disabled={
          publish.isPending ||
          isLoadingLicense ||
          (needsImageryLicense && !imageryLicense)
        }
        onClick={() =>
          publish.mutate(
            needsImageryLicense ? { imagery_license: imageryLicense } : {},
            {
              onSuccess: () => {
                onStarted();
                showSuccessToast(
                  "Publishing to Hugging Face started. The repository is private.",
                );
              },
            },
          )
        }
        className={ACTION}
      >
        <UploadIcon aria-hidden className="size-4" />
        Publish to Hugging Face
      </button>
    </>
  );
};

type AdminMenuProps = {
  entry: CatalogEntry;
  /** The row behind a prediction entry; its publish form needs more than the entry holds. */
  prediction?: PredictionRow;
  needsImageryLicense?: boolean;
  isLoadingLicense?: boolean;
};

export const AdminMenu = ({
  entry,
  prediction,
  needsImageryLicense = false,
  isLoadingLicense = false,
}: AdminMenuProps) => {
  const pin = usePin(entry.kind, entry.id);
  const [isPublishOpen, setPublishOpen] = useState(false);
  const dialog = {
    isOpened: isPublishOpen,
    onClose: () => setPublishOpen(false),
  };
  // The API answers 409 when a private prediction is pinned.
  const canPin = entry.kind === "training" || !entry.isPrivate;
  return (
    <>
      <HeaderMenu
        label="Admin"
        className="border-dark text-dark hover:bg-off-white"
      >
        {(close) => (
          <div className="flex flex-col">
            {canPin && (
              <div className="flex min-h-11 items-center px-3">
                <Switch
                  checked={entry.isPinned}
                  disabled={pin.isPending}
                  handleSwitchChange={({ target }) =>
                    pin.mutate(!entry.isPinned, {
                      onError: () => (target.checked = entry.isPinned),
                    })
                  }
                >
                  <span className="text-sm font-medium">
                    Pin this{" "}
                    {entry.kind === "training" ? "dataset" : "prediction"}
                  </span>
                </Switch>
              </div>
            )}
            <button
              type="button"
              onClick={() => {
                close();
                setPublishOpen(true);
              }}
              className={ACTION}
            >
              <GlobeIcon aria-hidden className="size-4" />
              {entry.isPrivate ? "Publish to Datasets" : "Unpublish"}
            </button>
            {entry.kind === "training" && !entry.beforeImageryUrl && (
              <HuggingFaceForm
                datasetId={entry.id}
                needsImageryLicense={needsImageryLicense}
                isLoadingLicense={isLoadingLicense}
                onStarted={close}
              />
            )}
          </div>
        )}
      </HeaderMenu>
      {prediction && <PublishDialog {...dialog} prediction={prediction} />}
      {entry.kind === "training" && (
        <PublishDatasetDialog
          {...dialog}
          dataset={entry}
          needsImageryLicense={needsImageryLicense}
          isLoadingLicense={isLoadingLicense}
        />
      )}
    </>
  );
};

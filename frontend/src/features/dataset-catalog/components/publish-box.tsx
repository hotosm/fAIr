import { useState } from "react";
import { Link } from "react-router-dom";
import { Badge } from "@/components/ui/badge";
import Dialog from "@/components/ui/dialog/dialog";
import { CheckIcon, CloseIcon } from "@/components/ui/icons";
import { GlobeIcon } from "@/components/ui/icons/globe-icon";
import { SHOELACE_SIZES } from "@/enums";
import { usePublishPrediction } from "@/features/dataset-catalog/api/catalog";
import { useImageryItems } from "@/features/dataset-catalog/api/imagery-items";
import { LicenseSelect } from "@/features/dataset-catalog/components/license-select";
import type { PredictionRow } from "@/features/dataset-catalog/types";
import {
  entryPath,
  hasOsmShapes,
} from "@/features/dataset-catalog/utils/entries";
import {
  isModelNonCommercial,
  isNonCommercial,
  isUnlicensed,
  licenseLabel,
  OSM_LICENSE,
  PUBLISH_LICENSES,
} from "@/features/dataset-catalog/utils/licenses";
import { useStacModelItem } from "@/features/try-fair/hooks/use-base-models";
import { useResultFeatures } from "@/features/user-profile/components/map-requests/map-request-result-map";
import {
  largeResultTilesUrl,
  useResultTileFields,
} from "@/features/user-profile/components/map-requests/result-tiles";
import type { TOfflinePrediction } from "@/types";
import { showSuccessToast } from "@/utils";

type PublishBoxProps = {
  prediction: TOfflinePrediction | PredictionRow;
  /** Links to the page in Datasets; leave off on that page itself. */
  showLink?: boolean;
};

const BUTTON = "min-h-11 rounded-lg px-4 font-medium disabled:opacity-50";

const useSources = (prediction: PublishBoxProps["prediction"]) => {
  const [first, second] = Object.values(
    prediction.imagery ?? { image: prediction.image_uri },
  );
  const latest = useImageryItems(first, prediction.geometry);
  const other = useImageryItems(second, prediction.geometry);
  const images = [latest, ...(second ? [other] : [])];
  const { data: model } = useStacModelItem(prediction.local_model_stac_id);
  const tilesUrl = largeResultTilesUrl(prediction);
  const { data: result, isLoading: isResultLoading } = useResultFeatures(
    tilesUrl ? undefined : prediction.assets?.geojson,
  );
  const { data: tileFields, isLoading: areFieldsLoading } =
    useResultTileFields(tilesUrl);
  const warnings = [
    [...(latest.data ?? []), ...(other.data ?? [])].some(({ license }) =>
      isNonCommercial(license ?? ""),
    ) && "Imagery: non-commercial",
    (latest.isError || other.isError) && "Imagery: license could not be loaded",
    isModelNonCommercial(model) && "Model: non-commercial",
  ].filter((warning) => typeof warning === "string");
  return {
    warnings,
    isLoading:
      latest.isLoading ||
      other.isLoading ||
      isResultLoading ||
      areFieldsLoading,
    needsImageryLicense: images.some(
      ({ data, isLoading }) =>
        !isLoading &&
        (!data?.length || isUnlicensed(data.map(({ license }) => license))),
    ),
    isFromOsm: tilesUrl
      ? !!tileFields?.includes("osm_id")
      : hasOsmShapes(result),
  };
};

const PublishForm = ({ prediction }: PublishBoxProps) => {
  const publish = usePublishPrediction(prediction.id);
  const { warnings, isLoading, isFromOsm, needsImageryLicense } =
    useSources(prediction);
  const [imageryLicense, setImageryLicense] = useState("");
  const [choice, setLicense] = useState(PUBLISH_LICENSES[0]);
  const license = isFromOsm ? OSM_LICENSE : choice;
  const [note, setNote] = useState("");
  const submit = () =>
    publish.mutate(
      {
        license,
        note: note.trim(),
        ...(needsImageryLicense && { imagery_license: imageryLicense }),
      },
      {
        onSuccess: () => showSuccessToast("Prediction published"),
      },
    );
  return (
    <div className="flex flex-col gap-3">
      <p className="leading-normal">
        Publishing lists this prediction in Datasets for anyone to download.
      </p>
      {isFromOsm ? (
        <div>
          <p className="font-medium">License</p>
          <p>{licenseLabel(OSM_LICENSE)} (OpenStreetMap shapes)</p>
        </div>
      ) : (
        <LicenseSelect label="License" value={license} onChange={setLicense} />
      )}
      {needsImageryLicense && (
        <LicenseSelect
          label="Imagery license"
          value={imageryLicense}
          onChange={setImageryLicense}
        />
      )}
      {warnings.length > 0 && (
        <div role="note" className="text-[13px] leading-normal">
          <Badge variant="yellow" className="mb-1.5 h-fit [&_span]:normal-case">
            Source licenses
          </Badge>
          <ul className="list-disc pl-4">
            {warnings.map((warning) => (
              <li key={warning}>{warning}</li>
            ))}
          </ul>
        </div>
      )}
      <label className="flex flex-col gap-1.5">
        Notes for users (optional)
        <textarea
          value={note}
          onChange={(event) => setNote(event.target.value)}
          maxLength={1000}
          rows={3}
          className="rounded-md border border-gray-border bg-white p-2.5 outline-none focus:border-grey"
        />
      </label>
      <button
        type="button"
        disabled={
          isLoading ||
          publish.isPending ||
          (needsImageryLicense && !imageryLicense)
        }
        onClick={submit}
        className={`${BUTTON} bg-dark text-white`}
      >
        Publish prediction
      </button>
    </div>
  );
};

const Published = ({ prediction, showLink = false }: PublishBoxProps) => {
  const publish = usePublishPrediction(prediction.id);
  return (
    <>
      <p className="leading-normal">
        Listed in Datasets for anyone to download.
      </p>
      {showLink && (
        <Link
          to={entryPath({ kind: "predictions", id: prediction.id })}
          className="flex min-h-11 items-center justify-center rounded-lg bg-dark px-4 font-medium text-white"
        >
          View in Datasets
        </Link>
      )}
      <button
        type="button"
        disabled={publish.isPending}
        onClick={() =>
          publish.mutate(null, {
            onSuccess: () => showSuccessToast("Prediction unpublished"),
          })
        }
        className={`${BUTTON} border border-dark bg-white`}
      >
        Unpublish
      </button>
    </>
  );
};

/** The publish form for a private prediction, or Unpublish for a published one, in a dialog. */
export const PublishDialog = ({
  isOpened,
  onClose,
  ...props
}: PublishBoxProps & { isOpened: boolean; onClose: () => void }) => {
  const isPrivate = props.prediction.visibility === "private";
  return (
    <Dialog
      isOpened={isOpened}
      closeDialog={onClose}
      noHeader
      borderRadius="rounded"
      size={SHOELACE_SIZES.SMALL}
    >
      <div className="flex flex-col gap-4 p-1 text-sm text-dark sm:p-2">
        <div className="flex items-center justify-between border-b border-gray-border pb-3">
          <div className="flex items-center gap-2">
            <GlobeIcon className="size-4" />
            <h3 className="text-xs font-semibold">
              {isPrivate ? "Publish" : "Published"}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="rounded-lg p-1 text-dark transition-colors hover:text-gray-600"
          >
            <CloseIcon className="size-5" />
          </button>
        </div>
        {isPrivate ? <PublishForm {...props} /> : <Published {...props} />}
      </div>
    </Dialog>
  );
};

/** The globe, with a check once the result is listed in Datasets. */
export const PublishIcon = ({ published }: { published: boolean }) => (
  <span className="relative inline-flex">
    <GlobeIcon className="size-6" />
    {published && (
      <CheckIcon
        aria-hidden="true"
        className="absolute -bottom-1 -right-1 size-3.5 rounded-full bg-primary p-0.5 text-white"
      />
    )}
  </span>
);

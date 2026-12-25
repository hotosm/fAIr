import { InfoIcon } from "@/components/ui/icons";

/** Why the Map button is turned off for lack of a model. */
export type MapUnavailableReason =
  | "no-samples"
  | "no-model-for-feature"
  | "no-model-chosen";

/**
 * Tells the user why Map is disabled when the chosen feature has no model,
 * and points them to the model picker to choose another. ("No samples" has no
 * notice: the model picker says so itself.)
 */
export const MapUnavailableNotice = ({
  featureLabel,
  onOpenModelPicker,
  isAuthenticated = false,
  isAdvancedMode = false,
}: {
  featureLabel: string;
  onOpenModelPicker?: () => void;
  isAuthenticated?: boolean;
  isAdvancedMode?: boolean;
}) => {
  const title = `A model for ${featureLabel} isn't available yet`;
  const body = `Map is turned off. ${
    !isAuthenticated
      ? "Choose another feature, or log in and switch to Advanced to use any model."
      : isAdvancedMode
        ? "Choose another feature or another model."
        : "Choose another feature, or switch to Advanced to use any model."
  }`;
  return (
    <div
      role="status"
      className="flex gap-2 rounded-lg border border-[#FEDF89] bg-[#FFFAEB] p-3 text-xs text-dark"
    >
      <InfoIcon className="mt-0.5 size-4 shrink-0 text-[#B54708]" />
      <div className="flex flex-col gap-1">
        <p className="font-semibold">{title}</p>
        <p className="text-grey">{body}</p>
        {onOpenModelPicker && (
          <button
            type="button"
            onClick={onOpenModelPicker}
            className="mt-1 w-fit font-medium text-primary underline"
          >
            Open model picker
          </button>
        )}
      </div>
    </div>
  );
};

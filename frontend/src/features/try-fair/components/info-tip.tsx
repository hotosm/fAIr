import { InfoIcon } from "@/components/ui/icons";
import { ToolTip } from "@/components/ui/tooltip";
import { ToolTipPlacement } from "@/enums";

/** An (i) button whose tip opens on hover, keyboard focus or a click. */
export const InfoTip = ({
  label,
  content,
  placement,
}: {
  label: string;
  content: string;
  placement: ToolTipPlacement;
}) => (
  <ToolTip content={content} placement={placement} pinOnClick>
    <button
      type="button"
      aria-label={`About ${label}`}
      className="flex items-center text-grey p-1.5 -m-1.5"
    >
      <InfoIcon className="size-3 text-grey" />
    </button>
  </ToolTip>
);

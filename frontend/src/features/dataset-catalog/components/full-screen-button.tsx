import { MaximizeIcon } from "@/components/ui/icons";
import { ToolTip } from "@/components/ui/tooltip";
import { ToolTipPlacement } from "@/enums";

/** Shows the surrounding figure full screen, where the browser allows it. */
export const FullScreenButton = () =>
  document.fullscreenEnabled && (
    <ToolTip placement={ToolTipPlacement.RIGHT} content="Full screen">
      <button
        type="button"
        aria-label="Full screen map"
        onClick={(event) =>
          document.fullscreenElement
            ? document.exitFullscreen()
            : event.currentTarget.closest("figure")?.requestFullscreen()
        }
        className="flex size-8 items-center justify-center rounded-b-[4px] bg-white text-dark"
      >
        <MaximizeIcon aria-hidden className="size-4" />
      </button>
    </ToolTip>
  );

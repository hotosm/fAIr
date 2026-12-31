import useScreenSize from "@/hooks/use-screen-size";
import { ArrowMoveIcon } from "@/components/ui/icons";
import { Map } from "maplibre-gl";
import { MAP_CONTENT } from "@/constants";
import { ToolTip } from "@/components/ui/tooltip";
import type { ToolTipPlacement } from "@/enums";
import { ReactNode, useCallback } from "react";
import { cn } from "@/utils";

export const FitToBounds = ({
  map,
  bounds,
  mobileClassName = "p-2.5 border border-gray-border md:border-0",
  rounded = true,
  onClick,
  tooltipContent,
  buttonClassName,
  iconClassName,
  BoundsIcon,
  placement,
}: {
  map: Map | null;
  bounds: any;
  mobileClassName?: string;
  rounded?: boolean;
  tooltipContent?: string;
  buttonClassName?: string;
  iconClassName?: string;
  BoundsIcon?: ReactNode;
  placement?: ToolTipPlacement;

  /** Override the default fitBounds click handler. */
  onClick?: () => void;
}) => {
  const { isSmallViewport } = useScreenSize();

  const fitToBounds = useCallback(() => {
    if (onClick) {
      onClick();
      return;
    }
    if (!map || !bounds) return;
    map?.fitBounds(bounds);
  }, [map, bounds, onClick]);
  const label = tooltipContent || MAP_CONTENT.controls.fitToBounds.tooltip;

  return (
    <ToolTip content={label} placement={placement}>
      <button
        className={cn(
          "bg-white",
          isSmallViewport
            ? mobileClassName
            : "p-1.5 flex justify-center items-center",
          rounded && "rounded-[4px]",
          buttonClassName,
        )}
        aria-label={label}
        onClick={fitToBounds}
      >
        {BoundsIcon ?? (
          <ArrowMoveIcon className={cn("icon-lg", iconClassName)} />
        )}
      </button>
    </ToolTip>
  );
};

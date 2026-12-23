import { useLayoutEffect, useRef, useState } from "react";
import {
  ThumbDownIcon,
  ThumbUpIcon,
} from "@/features/feedback/components/thumb-icons";
import { FeatureVerdict } from "@/features/feedback/types";
import { cn } from "@/utils";
import { ToolTip } from "@/components/ui/tooltip";
import { ToolTipPlacement } from "@/enums";
import { CloseIcon } from "@/components/ui/icons";
import { Spinner } from "@/components/ui/spinner";

type FeatureFeedbackPopupProps = {
  /** Screen position (px, relative to the map container) the popup hangs from. */
  x: number;
  y: number;
  verdict: FeatureVerdict | undefined;
  onVerdict: (verdict: FeatureVerdict) => void;
  /** True while the mark is being saved; the buttons are locked until done. */
  isPending?: boolean;
  /** How many features the thumbs apply to; above one, a count and Clear show. */
  selectedCount?: number;
  onClearSelection?: () => void;
};

/** Space (px) kept between the popup and the map edge. */
const EDGE_MARGIN_PX = 8;

const buttonClassName =
  "flex size-8 items-center justify-center rounded-[55px] bg-[#F0EFEF] transition-colors";

/** Thumbs up / down card anchored under a selected prediction. */
export const FeatureFeedbackPopup = ({
  x,
  y,
  verdict,
  onVerdict,
  isPending = false,
  selectedCount = 1,
  onClearSelection,
}: FeatureFeedbackPopupProps) => {
  const isValid = verdict === FeatureVerdict.VALID;
  const withTooltip = (label: string, button: React.ReactNode) => (
    <ToolTip content={label} placement={ToolTipPlacement.BOTTOM}>
      {button}
    </ToolTip>
  );
  const isInvalid = verdict === FeatureVerdict.INVALID;
  const popupRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState({ left: x, top: y, inView: true });

  // Re-measured on resize: the tooltip web components render late.
  useLayoutEffect(() => {
    const popup = popupRef.current;
    if (!popup) return;
    const place = () => {
      const map = popup.offsetParent;
      let left = x;
      let top = y;
      let inView = true;
      if (map instanceof HTMLElement) {
        inView =
          x >= 0 && x <= map.clientWidth && y >= 0 && y <= map.clientHeight;
        const half = popup.offsetWidth / 2;
        const maxLeft = map.clientWidth - half - EDGE_MARGIN_PX;
        const maxTop = map.clientHeight - popup.offsetHeight - EDGE_MARGIN_PX;
        left = Math.max(half + EDGE_MARGIN_PX, Math.min(x, maxLeft));
        top = Math.max(EDGE_MARGIN_PX, Math.min(y, maxTop));
      }
      setPosition((current) =>
        current.left === left &&
        current.top === top &&
        current.inView === inView
          ? current
          : { left, top, inView },
      );
    };
    place();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(place);
    observer.observe(popup);
    return () => observer.disconnect();
  }, [x, y]);
  const isShifted = position.left !== x || position.top !== y;

  return (
    <div
      ref={popupRef}
      data-feature-feedback-popup
      className={cn(
        "absolute z-20 -translate-x-1/2 pt-2",
        !position.inView && "invisible",
      )}
      style={{ left: position.left, top: position.top }}
      // Keep clicks on the card from reaching the map underneath.
      onClick={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
    >
      {!isShifted && (
        <div
          aria-hidden
          className="absolute left-1/2 top-0.5 size-3 -translate-x-1/2 rotate-45 bg-white"
        />
      )}
      <div
        role="group"
        aria-label="Is this feature correct?"
        aria-busy={isPending}
        className="relative flex items-center gap-1.5 rounded-lg bg-white p-1.5 shadow-lg"
      >
        {withTooltip(
          "Mark as valid",
          <button
            type="button"
            aria-label="Mark as valid"
            aria-pressed={isValid}
            disabled={isPending}
            onClick={() => onVerdict(FeatureVerdict.VALID)}
            className={cn(
              buttonClassName,
              isValid ? "bg-[#23C16B] text-white " : "bg-off-white text-dark ",
            )}
          >
            <ThumbUpIcon
              className={`size-4 ${isValid ? "text-white" : "text-dark"}`}
            />
          </button>,
        )}
        {withTooltip(
          "Mark as invalid",
          <button
            type="button"
            aria-label="Mark as invalid"
            aria-pressed={isInvalid}
            disabled={isPending}
            onClick={() => onVerdict(FeatureVerdict.INVALID)}
            className={cn(
              buttonClassName,
              isInvalid ? "bg-primary text-white " : "bg-off-white text-dark ",
            )}
          >
            <ThumbDownIcon
              className={`size-4 ${isInvalid ? "text-white" : "text-dark"}`}
            />
          </button>,
        )}
        {isPending && <Spinner style={{ fontSize: "1rem" }} />}
        {selectedCount > 1 && (
          <>
            <span className="px-1 text-sm text-dark whitespace-nowrap">
              {selectedCount} selected
            </span>
            {withTooltip(
              "Clear selection",
              <button
                type="button"
                aria-label="Clear selection"
                disabled={isPending}
                onClick={onClearSelection}
                className={cn(buttonClassName, "bg-off-white text-dark")}
              >
                <CloseIcon className="size-4" />
              </button>,
            )}
          </>
        )}
      </div>
    </div>
  );
};

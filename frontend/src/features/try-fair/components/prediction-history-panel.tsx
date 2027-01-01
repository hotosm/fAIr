import { useEffect, useState } from "react";
import type { PredictionHistoryEntry } from "@/features/try-fair/api/user-state";
import { FeatureBadge } from "@/features/try-fair/components/model-picker/model-picker-badges";
import { Drawer } from "@/components/ui/drawer";
import { DrawerPlacements } from "@/enums";
import { cn } from "@/utils";
import { elapsedTime } from "@/features/try-fair/utils/common";
import useScreenSize from "@/hooks/use-screen-size";
import { CompareIcon } from "@/components/ui/icons/compare-icon";
import { canCompare } from "@/features/try-fair/utils/prediction-history";

export function PredictionHistoryPanel({
  open,
  entries,
  activeId,
  disabled,
  comparedId,
  onSelect,
  onCompare,
  onClose,
}: {
  open: boolean;
  entries: PredictionHistoryEntry[];
  activeId: string | null;
  disabled: boolean;
  comparedId: string | null;
  onSelect: (entry: PredictionHistoryEntry) => void;
  onCompare: (entry: PredictionHistoryEntry | null) => void;
  onClose: () => void;
}) {
  const { isSmallViewport } = useScreenSize();
  const [now, setNow] = useState(Date.now);
  const active = entries.find((entry) => entry.id === activeId);
  useEffect(() => {
    if (!open) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 60000);
    return () => window.clearInterval(timer);
  }, [open]);
  // Shoelace 2.20 ignores Escape on contained drawers.
  useEffect(() => {
    if (!open) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      const inDialog =
        event.target instanceof Element && event.target.closest("sl-dialog");
      if (event.key === "Escape" && !event.defaultPrevented && !inDialog)
        onClose();
    };
    document.addEventListener("keydown", closeOnEscape);
    return () => document.removeEventListener("keydown", closeOnEscape);
  }, [open, onClose]);

  return (
    <Drawer
      id="prediction-history"
      contained
      open={open}
      setOpen={(isOpen) => {
        if (!isOpen) onClose();
      }}
      // Phones get a bottom sheet over the map; larger screens a side panel.
      placement={
        isSmallViewport ? DrawerPlacements.BOTTOM : DrawerPlacements.END
      }
      label="Recent runs"
      noHeader={false}
      className={cn(
        "[&::part(base)]:z-20 [&::part(body)]:p-3 [&::part(title)]:text-sm",
        isSmallViewport
          ? "[&::part(panel)]:h-[60dvh] [&::part(panel)]:rounded-t-2xl"
          : "[&::part(panel)]:h-full [&::part(panel)]:w-[322px] [&::part(panel)]:max-w-full",
      )}
    >
      {entries.length === 0 ? (
        <p className="text-sm text-grey">
          You haven't run the model yet. Select Map to run it.
        </p>
      ) : (
        <ul className="space-y-3">
          {[...entries].reverse().map((entry) => {
            const current = entry.id === activeId;
            const featureCount =
              entry.snapshot.prediction_result.predictions.features.length;
            const compared = entry.id === comparedId;
            const comparable = canCompare(entry, active);
            return (
              <li key={entry.id} className="relative">
                <button
                  type="button"
                  disabled={disabled}
                  aria-current={current ? "true" : undefined}
                  onClick={() => {
                    onSelect(entry);
                    if (isSmallViewport) onClose();
                  }}
                  className={cn(
                    "w-full text-left rounded-lg border-2 p-3 space-y-1 disabled:opacity-60",
                    current
                      ? "border-primary bg-frosted-blue"
                      : "border-transparent hover:bg-frosted-blue",
                  )}
                >
                  <p className="text-sm font-semibold text-dark">
                    {entry.snapshot.name}
                  </p>
                  <p
                    className="text-xs text-grey truncate"
                    title={entry.snapshot.model.title}
                  >
                    Model: {entry.snapshot.model.title}
                  </p>
                  <FeatureBadge label={entry.snapshot.category} />
                  <p className="text-xs text-grey">
                    {featureCount.toLocaleString()} feature
                    {featureCount === 1 ? "" : "s"} detected
                  </p>
                  <p className="text-xs text-grey pt-1">
                    {elapsedTime(entry.created_at, now)}
                  </p>
                </button>
                {!current && active && (
                  <button
                    type="button"
                    disabled={disabled || !comparable}
                    aria-pressed={compared}
                    aria-label={`Compare with ${entry.snapshot.model.title}`}
                    title={
                      comparable
                        ? undefined
                        : "Only results of the same feature in the same area can be compared"
                    }
                    onClick={() => onCompare(compared ? null : entry)}
                    className={cn(
                      "absolute right-3 bottom-3 flex items-center gap-1.5 rounded-lg border px-3 py-1 text-xs disabled:cursor-not-allowed disabled:opacity-40",
                      compared
                        ? "bg-secondary text-primary border-[#D63F4080]"
                        : "bg-white text-dark border-gray-border",
                    )}
                  >
                    <CompareIcon />
                    {compared ? "Comparing" : "Compare"}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Drawer>
  );
}

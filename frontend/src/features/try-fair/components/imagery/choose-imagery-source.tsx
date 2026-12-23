import { ImagerySource } from "@/enums";
import { cn } from "@/utils";
import { IMAGERY_SOURCES } from "@/features/try-fair/utils/common";

/**
 * The OpenAerialMap / Custom Imagery pill radio toggle at the top of the
 * imagery/location dialog.
 */
export const ImagerySourceToggle = ({
  expanded = false,
  isCustomImageryEnabled = true,
  value,
  onChange,
  recent,
}: {
  expanded?: boolean;
  isCustomImageryEnabled?: boolean;
  value: ImagerySource;
  onChange: (source: ImagerySource) => void;
  /** Adds a "Recent" option for imagery used before. */
  recent?: { selected: boolean; onSelect: () => void };
}) => (
  <div
    role="radiogroup"
    aria-label="Imagery source"
    className={
      expanded
        ? "flex items-center rounded-lg bg-off-white p-1 gap-1 w-full max-w-[420px] mx-auto"
        : // Side by side on every screen size, as in the mobile design.
          "flex items-center max-w-[500px] w-full mx-auto justify-center gap-2 sm:gap-3"
    }
  >
    {[
      ...IMAGERY_SOURCES.filter(
        (source) =>
          source.value !== ImagerySource.CUSTOM || isCustomImageryEnabled,
      ),
      // Recent has no source of its own: it lists imagery from either.
      ...(recent ? [{ value: null, label: "Recent" }] : []),
    ].map((source) => {
      const isRecent = source.value === null;
      const isSelected = isRecent
        ? Boolean(recent?.selected)
        : !recent?.selected && value === source.value;
      return (
        <button
          key={source.label}
          type="button"
          role="radio"
          aria-checked={isSelected}
          onClick={() =>
            isRecent ? recent?.onSelect() : onChange(source.value)
          }
          className={
            expanded
              ? cn(
                  "flex flex-1 min-w-0 items-center justify-center gap-2 px-3 py-2.5 rounded-md border text-sm transition-colors",
                  isSelected
                    ? "border-gray-border bg-white text-dark shadow-sm font-semibold"
                    : "border-transparent text-grey hover:text-dark",
                )
              : cn(
                  "flex flex-1 min-w-0 items-center bg-frosted-blue justify-between gap-2 sm:gap-6 md:min-w-[200px] px-3 py-2 sm:px-4 sm:py-2.5 rounded-lg border transition-colors",
                  isSelected ? "border-primary" : "border-transparent",
                )
          }
        >
          <span
            className={
              expanded
                ? "whitespace-nowrap"
                : "truncate text-xs sm:text-sm text-dark"
            }
          >
            {source.label}
          </span>
          {!expanded && (
            <span
              className={cn(
                "w-4 h-4 rounded-full border flex items-center justify-center shrink-0",
                isSelected ? "border-primary" : "border-gray-border",
              )}
            >
              {isSelected && (
                <span className="w-2.5 h-2.5 rounded-full bg-primary" />
              )}
            </span>
          )}
        </button>
      );
    })}
  </div>
);

import { ChevronDownIcon, LegendBookIcon } from "@/components/ui/icons";
import { ToolTip } from "@/components/ui/tooltip";
import { START_MAPPING_PAGE_CONTENT } from "@/constants";
import {
  type LegendItem,
  LegendRow,
} from "@/features/start-mapping/components/map/legend-control";
import useScreenSize from "@/hooks/use-screen-size";
import { cn } from "@/utils";
import { useEffect, useRef, useState } from "react";

type Props = { sides: { title: string; items: LegendItem[] }[] };

const { toolTip } = START_MAPPING_PAGE_CONTENT.map.controls.legendControl;

/** One legend for two compared results, each model's classes folded under its title. */
export const TryFairComparisonLegend = ({ sides }: Props) => {
  const [expanded, setExpanded] = useState(true);
  const [openSides, setOpenSides] = useState<number[]>([]);
  const [touched, setTouched] = useState(false);
  const cardRef = useRef<HTMLDivElement>(null);
  const { isSmallViewport } = useScreenSize();

  // Starts folded while the column it sits in can't fit everything, until the user toggles it.
  useEffect(() => {
    const column = cardRef.current?.parentElement;
    if (!column || touched) return;
    const observer = new ResizeObserver(() => {
      if (column.scrollHeight > column.clientHeight) setExpanded(false);
    });
    observer.observe(column);
    return () => observer.disconnect();
  }, [touched]);

  return (
    <div
      ref={cardRef}
      className={cn(
        "flex flex-col gap-y-4 bg-white text-left rounded-xl border border-gray-border",
        isSmallViewport ? "p-3" : "w-60 p-4",
      )}
    >
      <button
        type="button"
        aria-expanded={expanded}
        className="sticky top-0 z-[1] -mt-2.5 -mb-2 pt-2.5 pb-2 bg-white w-full flex items-start justify-between gap-x-10"
        onClick={() => {
          setTouched(true);
          setExpanded((previous) => !previous);
        }}
      >
        <p className="w-full text-left text-dark font-semibold text-sm">
          Legend
        </p>
        <ToolTip content={expanded ? toolTip.hide : toolTip.show}>
          <LegendBookIcon className="icon shrink-0" />
        </ToolTip>
      </button>
      {expanded &&
        sides.map(({ title, items }, index) => {
          const open = openSides.includes(index);
          return (
            <div key={index} className="flex flex-col gap-y-3">
              <button
                type="button"
                aria-expanded={open}
                className="w-full flex gap-4 items-center justify-between text-xs font-semibold text-dark"
                onClick={() => {
                  setTouched(true);
                  setOpenSides((previous) =>
                    open
                      ? previous.filter((side) => side !== index)
                      : [...previous, index],
                  );
                }}
              >
                <span className="min-w-0 break-words text-left">{title}</span>
                <ChevronDownIcon
                  className={cn(
                    "size-4 text-grey shrink-0 transition-transform",
                    open && "rotate-180",
                  )}
                />
              </button>
              {open &&
                items.map((item, row) => (
                  <LegendRow key={row} {...item} compact />
                ))}
            </div>
          );
        })}
    </div>
  );
};

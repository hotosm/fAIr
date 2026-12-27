import { LegendBookIcon } from "@/components/ui/icons";
import { PanelIcon } from "@/features/feedback/components/panel-icon";
import { ToolTip } from "@/components/ui/tooltip";
import useScreenSize from "@/hooks/use-screen-size";
import { START_MAPPING_PAGE_CONTENT } from "@/constants";
import {
  type ReactNode,
  useState,
  useCallback,
  useEffect,
  useRef,
} from "react";
import { PredictedFeatureStatus } from "@/enums/start-mapping";
import { PREDICTED_LAYER_STATUS_COLORS } from "@/config";

export type LegendItem = {
  label: string;
  fillColor: string;
  fillOpacity: number;
  shape?: "square" | "circle";
};

const statusLegend = [
  {
    status: PredictedFeatureStatus.ACCEPTED,
    label:
      START_MAPPING_PAGE_CONTENT.map.controls.legendControl.acceptedPredictions,
    fillColor: PREDICTED_LAYER_STATUS_COLORS[PredictedFeatureStatus.ACCEPTED],
    fillOpacity: 0.3,
  },
  {
    status: PredictedFeatureStatus.REJECTED,
    label:
      START_MAPPING_PAGE_CONTENT.map.controls.legendControl.rejectedPredictions,
    fillColor: PREDICTED_LAYER_STATUS_COLORS[PredictedFeatureStatus.REJECTED],
    fillOpacity: 0.3,
  },
  {
    status: PredictedFeatureStatus.UNTOUCHED,
    label:
      START_MAPPING_PAGE_CONTENT.map.controls.legendControl.predictionResults,
    fillColor: PREDICTED_LAYER_STATUS_COLORS[PredictedFeatureStatus.UNTOUCHED],
    fillOpacity: 0.3,
  },
];

const FillLegendStyle = ({
  fillColor,
  fillOpacity,
  shape = "square",
}: {
  fillColor: string;
  fillOpacity: number;
  shape?: "square" | "circle";
}) => (
  <span
    className={`block border-[1px] flex-shrink-0 ${shape === "circle" ? "w-3 h-3 rounded-full" : "w-4 h-3 rounded-[2px]"}`}
    style={{
      backgroundColor: `rgba(${parseInt(fillColor.slice(1, 3), 16)}, ${parseInt(
        fillColor.slice(3, 5),
        16,
      )}, ${parseInt(fillColor.slice(5, 7), 16)}, ${fillOpacity})`,
      borderColor: fillColor,
    }}
  ></span>
);

export const LegendRow = ({
  label,
  fillColor,
  fillOpacity,
  shape,
  compact = false,
}: LegendItem & { compact?: boolean }) => (
  <p
    className={`w-full flex items-start text-dark gap-x-2 break-words ${compact ? "text-xs" : "text-body-4 md:text-body-3"}`}
  >
    <span className="flex h-[1lh] shrink-0 items-center">
      <FillLegendStyle
        fillColor={fillColor}
        fillOpacity={fillOpacity}
        shape={shape}
      />
    </span>
    <span className="min-w-0">{label}</span>
  </p>
);

/** The phone legend: a folded pill that opens into a capped card where only the list scrolls. */
export const LegendPhoneCard = ({
  title,
  expanded,
  onToggle,
  children,
}: {
  title: string;
  expanded: boolean;
  onToggle: () => void;
  children: ReactNode;
}) =>
  expanded ? (
    <div className="flex max-h-[30dvh] flex-col gap-3 rounded-lg bg-white p-3 shadow-md">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-semibold text-dark">{title}</p>
        <button
          type="button"
          aria-label="Hide legend"
          aria-expanded
          onClick={onToggle}
          className="rounded-md p-1 text-dark hover:bg-black/5"
        >
          <PanelIcon className="size-5" />
        </button>
      </div>
      <div className="scroll-shadows flex min-h-0 flex-col gap-y-3 overflow-y-auto">
        {children}
      </div>
    </div>
  ) : (
    <button
      type="button"
      aria-expanded={false}
      onClick={onToggle}
      className="ml-auto flex w-fit items-center gap-2 rounded-lg bg-white px-3 py-2 text-sm text-dark shadow-md"
    >
      {title}
      <PanelIcon className="size-5" />
    </button>
  );

export const Legend = ({
  disableDefaultPrediction = false,
  title = "Predictions",
  subtitle,
  items,
  position = "bottom-right",
  compact = false,
}: {
  disableDefaultPrediction?: boolean;
  title?: string;
  subtitle?: string;
  items?: LegendItem[];
  /** "static" leaves placement to the parent. */
  position?: "bottom-right" | "bottom-left" | "static";
  /** Text sized to match the try-now side panel and Results card. */
  compact?: boolean;
}) => {
  const { isSmallViewport } = useScreenSize();
  const [expandLegend, setExpandLegend] = useState(
    !(position === "static" && isSmallViewport),
  );
  const [touched, setTouched] = useState(false);
  const cardRef = useRef<HTMLButtonElement>(null);

  const handleToggleExpand = useCallback(() => {
    setTouched(true);
    setExpandLegend((prev) => !prev);
  }, []);

  // A "static" legend on a phone floats over the map, so it starts folded until the user toggles it.
  useEffect(() => {
    if (position === "static" && isSmallViewport && !touched)
      setExpandLegend(false);
  }, [position, isSmallViewport, touched]);

  // A "static" legend on desktop starts folded while its parent column can't fit everything, until the user toggles it.
  useEffect(() => {
    const column = cardRef.current?.parentElement;
    if (position !== "static" || isSmallViewport || !column || touched) return;
    const observer = new ResizeObserver(() => {
      if (column.scrollHeight > column.clientHeight) setExpandLegend(false);
    });
    observer.observe(column);
    return () => observer.disconnect();
  }, [position, isSmallViewport, touched]);

  const legendItems: LegendItem[] = items
    ? items
    : statusLegend.filter((v) =>
        disableDefaultPrediction
          ? v.status !== PredictedFeatureStatus.UNTOUCHED
          : v,
      );

  // On a phone a column legend floats with the Results card, so it takes that card's look.
  if (position === "static" && isSmallViewport) {
    return (
      <LegendPhoneCard
        title={title}
        expanded={expandLegend}
        onToggle={handleToggleExpand}
      >
        {legendItems.map((item, id) => (
          <LegendRow key={id} {...item} compact={compact} />
        ))}
      </LegendPhoneCard>
    );
  }

  return (
    <button
      ref={cardRef}
      aria-expanded={expandLegend}
      className={`flex z-10 items-center gap-x-4 bg-white rounded-xl text-left ${isSmallViewport ? "p-3" : "w-60 p-4"} ${
        isSmallViewport
          ? "border border-gray-border"
          : position === "bottom-right"
            ? "absolute flex-col gap-y-4 right-3 bottom-16 rounded-[4px] border border-gray-border"
            : position === "bottom-left"
              ? "absolute flex-col gap-y-4 left-3 bottom-3 rounded-[4px] border border-gray-border"
              : "flex-col gap-y-4 rounded-[4px] border border-gray-border"
      }`}
      onClick={handleToggleExpand}
    >
      {!expandLegend && isSmallViewport && (
        <ToolTip
          content={
            START_MAPPING_PAGE_CONTENT.map.controls.legendControl.toolTip.show
          }
        >
          <LegendBookIcon className="icon-lg" />
        </ToolTip>
      )}

      {!isSmallViewport && (
        <div className="w-full flex items-start justify-between gap-x-10">
          <div className="w-full">
            <p
              className={`w-full text-dark font-semibold ${compact ? "text-sm" : "text-body-2base"}`}
            >
              {title}
            </p>
            {subtitle && expandLegend && (
              <p className="w-full text-grey text-body-4 mt-0.5">{subtitle}</p>
            )}
          </div>
          <ToolTip
            content={
              expandLegend
                ? START_MAPPING_PAGE_CONTENT.map.controls.legendControl.toolTip
                    .hide
                : START_MAPPING_PAGE_CONTENT.map.controls.legendControl.toolTip
                    .show
            }
          >
            <LegendBookIcon className="icon shrink-0" />
          </ToolTip>
        </div>
      )}

      {expandLegend && (
        <div
          className={`flex w-full ${isSmallViewport ? "flex-row gap-x-2" : "flex-col"} gap-y-3`}
        >
          {legendItems.map((item, id) => (
            <LegendRow key={id} {...item} compact={compact} />
          ))}
        </div>
      )}

      {expandLegend && isSmallViewport && (
        <ToolTip
          content={
            START_MAPPING_PAGE_CONTENT.map.controls.legendControl.toolTip.hide
          }
        >
          <LegendBookIcon className="icon-lg" />
        </ToolTip>
      )}
    </button>
  );
};

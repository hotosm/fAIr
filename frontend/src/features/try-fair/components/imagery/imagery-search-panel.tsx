import { useCallback, useEffect, useId, useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { createPortal } from "react-dom";
import { cn } from "@/utils";
import { Spinner } from "@/components/ui/spinner";
import {
  IMAGERY_COLLECTIONS,
  imageryItemKey,
  OAMImageryItem,
} from "@/features/try-fair/api/hot-imagery";
import { ExpandIcon } from "@/components/ui/icons/expand-icon";
import { SelectedModelBadge } from "@/features/try-fair/components/model-picker/model-picker-badges";
import {
  ArrowBackIcon,
  ChevronDownIcon,
  CloseIcon,
} from "@/components/ui/icons";
import useScreenSize from "@/hooks/use-screen-size";
import { Select } from "@/components/ui/form";
import { SHOELACE_SELECT_SIZES } from "@/enums";
import {
  DatePreset,
  ResolutionPreset,
} from "@/features/try-fair/types/imagery-types";
import {
  IMAGERY_DATE_OPTIONS,
  IMAGERY_RESOLUTION_PRESETS,
  formatAcquiredAt,
  formatGsd,
  withinDate,
  withinResolution,
} from "@/features/try-fair/utils/common";
import { EmptyGridIcon } from "@/components/ui/icons/empty-grid-icon";

const PROVIDER_OPTIONS = [
  { label: "Any provider", value: "" },
  ...Object.entries(IMAGERY_COLLECTIONS).map(([value, label]) => ({
    label,
    value,
  })),
];

const FilterSelect = <V extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: V;
  options: { label: string; value: V }[];
  onChange: (v: V) => void;
  label: string;
}) => {
  const mappedOptions = useMemo(
    () => options.map((o) => ({ name: o.label, value: o.value })),
    [options],
  );

  return (
    <Select
      options={mappedOptions}
      defaultValue={value}
      handleChange={(val) => onChange(val as V)}
      size={SHOELACE_SELECT_SIZES.SMALL}
      className={cn(
        "flex-grow basis-[140px] min-w-0",
        value &&
          "[&::part(combobox)]:border-primary [&::part(display-input)]:text-primary",
      )}
      placeholder={label}
    />
  );
};
const previewLayoutId = (item: OAMImageryItem) => `oam-preview-${item.id}`;
// Items of different collections can share an id.
const isSameItem = (a: OAMImageryItem | null, b: OAMImageryItem | null) =>
  Boolean(a && b && imageryItemKey(a) === imageryItemKey(b));
const PREVIEW_TRANSITION = {
  type: "tween",
  duration: 0.3,
  ease: "easeOut",
} as const;

const ImageryCard = ({
  item,
  isSelected,
  isExpanded,
  isPreviewSource,
  onSelect,
  onExpand,
  onPrepareExpand,
}: {
  item: OAMImageryItem;
  isSelected: boolean;
  /** Its image is open in the preview, so it's shown there instead. */
  isExpanded: boolean;
  /**
   * Last card opened in the preview: only its image shares a layout with
   * the preview (others would animate on every layout change).
   */
  isPreviewSource: boolean;
  onSelect: (item: OAMImageryItem) => void;
  onExpand: (item: OAMImageryItem) => void;
  /** Called just before an expand (press or focus), to set up the animation. */
  onPrepareExpand: (item: OAMImageryItem) => void;
}) => {
  const [previewFailed, setPreviewFailed] = useState(false);
  const previewUrl = previewFailed ? null : item.thumbnailUrl;
  return (
    // The card selects the image; the expand button (laid over the card's
    // bottom-left corner, as buttons can't nest) opens a large preview.
    <div className="relative h-full">
      <button
        type="button"
        aria-pressed={isSelected}
        onClick={() => onSelect(item)}
        className={cn(
          "w-full h-full text-left bg-frosted-blue min-h-[150px] rounded-lg p-2 border transition-colors flex flex-col gap-1.5",
          isSelected ? "border-primary" : "border-transparent",
        )}
      >
        <div className="w-full">
          <p
            className="flex w-full items-start gap-1.5 text-dark text-xs font-medium"
            title={item.title}
          >
            {item.phase && (
              <span className="shrink-0 rounded-full border border-gray-border bg-white px-1.5 text-[10px] font-normal uppercase text-grey">
                {item.phase}
              </span>
            )}
            <span className="line-clamp-3 break-words">
              {/* The phase badge shows "[POST] " or "[PRE] ", so the name leaves it out. */}
              {item.phase
                ? item.title.replace(`[${item.phase.toUpperCase()}] `, "")
                : item.title}
            </span>
          </p>
          <p className="text-grey text-xs">{formatAcquiredAt(item)}</p>
          <p className="text-grey text-xs truncate" title={item.provider}>
            {[
              formatGsd(item.gsd),
              item.provider,
              IMAGERY_COLLECTIONS[item.collection] ?? item.collection,
            ]
              .filter((name, index, names) => names.indexOf(name) === index)
              .join(" · ")}
          </p>
          {item.catalogId && !item.title.includes(item.catalogId) && (
            <p className="text-grey text-xs truncate" title="Catalog id">
              {item.catalogId}
            </p>
          )}
        </div>
        <div className="relative w-full">
          {previewUrl && isExpanded ? (
            <div className="w-full h-24" />
          ) : previewUrl ? (
            // Shares its layoutId with the preview, so it grows into it.
            <motion.img
              layoutId={isPreviewSource ? previewLayoutId(item) : undefined}
              transition={PREVIEW_TRANSITION}
              src={previewUrl}
              alt={item.title}
              loading="lazy"
              onError={() => setPreviewFailed(true)}
              className="w-full h-24 object-cover bg-off-white"
            />
          ) : (
            <div className="w-full h-24  flex items-center justify-center text-grey text-xs">
              No preview
            </div>
          )}
          {/* Room for the expand button below. */}
          <span aria-hidden className="mt-2 flex h-6 items-center justify-end">
            <SelectedModelBadge selected={isSelected} />
          </span>
        </div>
      </button>
      {previewUrl && (
        <button
          type="button"
          onPointerDown={() => onPrepareExpand(item)}
          onFocus={() => onPrepareExpand(item)}
          onClick={() => onExpand(item)}
          aria-label={`Expand image ${item.title}`}
          title="Expand image"
          className="absolute bottom-2 left-2 flex items-start rounded bg-white p-1 hover:bg-off-white"
        >
          <ExpandIcon className="size-4 text-dark" />
        </button>
      )}
    </div>
  );
};

/**
 * The image of an imagery card, enlarged in the middle of the imagery
 * selector. The image grows out of its card (shared layout animation).
 */
const ImageryPreview = ({
  item,
  container,
  onClose,
}: {
  item: OAMImageryItem;
  /** Element to centre over; the whole screen when not given. */
  container?: HTMLElement | null;
  onClose: () => void;
}) => {
  // Escape closes the preview only, not the imagery dialog underneath.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopImmediatePropagation();
      event.preventDefault();
      onClose();
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [onClose]);

  return createPortal(
    <motion.div
      role="dialog"
      aria-modal="true"
      aria-label={item.title}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.2 }}
      onClick={onClose}
      className={cn(
        "inset-0 z-50 flex items-center justify-center bg-black/40 p-4",
        container ? "absolute rounded-lg" : "fixed",
      )}
    >
      <div
        onClick={(event) => event.stopPropagation()}
        className="relative flex w-full max-w-[560px] flex-col items-center rounded-xl bg-white p-6 pt-12 shadow-xl"
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close image preview"
          className="absolute right-3 top-3 rounded-md p-1 text-dark hover:bg-off-white"
        >
          <CloseIcon className="size-5" />
        </button>
        <motion.img
          layoutId={previewLayoutId(item)}
          transition={PREVIEW_TRANSITION}
          src={item.thumbnailUrl ?? ""}
          alt={item.title}
          className="max-h-[55dvh] w-full object-contain"
        />
      </div>
    </motion.div>,
    container ?? document.body,
  );
};

/**
 * Imagery results for the selected grid square: beside the map on wider
 * screens, a collapsible sheet in the expanded selector, and on phones a
 * full view over the map with a Back button.
 */
export const OAMImageryPanel = ({
  expanded = false,
  cellSelected,
  images,
  loading,
  searchError = null,
  onRetrySearch,
  selectedItem,
  onSelect,
  onClose,
  previewContainer,
  nameFilter,
}: {
  expanded?: boolean;
  cellSelected: boolean;
  images: OAMImageryItem[];
  loading: boolean;
  /** Why the search failed; the list keeps any image already picked. */
  searchError?: string | null;
  onRetrySearch?: () => void;
  selectedItem: OAMImageryItem | null;
  onSelect: (item: OAMImageryItem | null) => void;
  /** Where the enlarged image preview is centred (the imagery dialog). */
  previewContainer?: HTMLElement | null;
  /** Close the images panel (clears the selected grid cell). */
  onClose: () => void;
  /** Text from the dialog's search box that the list is filtered by. */
  nameFilter: string;
}) => {
  const [isCollapsed, setIsCollapsed] = useState(false);
  const [expandedItem, setExpandedItem] = useState<OAMImageryItem | null>(null);
  // Kept after closing, so the image can animate back into its card.
  const [previewSourceId, setPreviewSourceId] = useState<string | null>(null);
  const closePreview = useCallback(() => setExpandedItem(null), []);
  const preparePreview = useCallback(
    (item: OAMImageryItem) => setPreviewSourceId(item.id),
    [],
  );
  const contentId = useId();
  const { isSmallViewport } = useScreenSize();
  const isPhone = isSmallViewport && !expanded;
  const [dateFilter, setDateFilter] = useState<DatePreset>("");
  const [resolutionFilter, setResolutionFilter] =
    useState<ResolutionPreset>("");
  const [providerFilter, setProviderFilter] = useState("");

  useEffect(() => {
    setIsCollapsed(false);
  }, [cellSelected, images]);

  const filtered = useMemo(() => {
    const query = nameFilter.trim().toLowerCase();
    return images.filter(
      (i) =>
        withinDate(i.acquiredAt, dateFilter) &&
        withinResolution(i.gsd, resolutionFilter) &&
        (providerFilter === "" || i.collection === providerFilter) &&
        (query === "" ||
          i.title.toLowerCase().includes(query) ||
          i.id.toLowerCase().includes(query) ||
          i.provider.toLowerCase().includes(query) ||
          (i.event ?? "").toLowerCase().includes(query)),
    );
  }, [images, nameFilter, dateFilter, resolutionFilter, providerFilter]);
  if (!cellSelected) return null;

  const resultsTitle = loading
    ? "Loading images…"
    : `${filtered.length} image${filtered.length === 1 ? "" : "s"} ${isPhone ? "within selected grid square" : "in this area"}`;

  return (
    <aside
      aria-label="Imagery results"
      className={cn(
        expanded
          ? "imagery-results"
          : isPhone
            ? // pt-28 leaves room for the dialog's search box and event picker on top.
              "absolute inset-0 z-40 flex flex-col overflow-hidden bg-white pt-28"
            : // top-[68px] keeps the list below the dialog's search box.
              "absolute top-[68px] bottom-4 left-4 z-10 w-[200px] md:w-[350px] bg-white rounded-lg shadow-lg flex flex-col overflow-hidden",
        expanded && isCollapsed && "imagery-results--collapsed",
      )}
    >
      <AnimatePresence>
        {expandedItem && (
          <ImageryPreview
            key={expandedItem.id}
            item={expandedItem}
            container={previewContainer}
            onClose={closePreview}
          />
        )}
      </AnimatePresence>
      {isPhone && (
        <div className="flex shrink-0 flex-col gap-3 pb-3">
          <button
            type="button"
            onClick={onClose}
            className="flex w-fit items-center gap-2 text-sm text-dark"
          >
            <ArrowBackIcon className="size-5" />
            Back
          </button>
          <div className="flex items-center gap-2">
            <h3 className="text-sm text-grey">{resultsTitle}</h3>
            {loading && <Spinner style={{ fontSize: "14px" }} />}
          </div>
        </div>
      )}
      <div
        className={cn(
          "px-4 py-3 flex items-center gap-2 shrink-0",
          isPhone && "hidden",
        )}
      >
        <h3 className="text-dark font-semibold text-sm flex-1">
          {resultsTitle}
        </h3>
        {loading && <Spinner style={{ fontSize: "14px" }} />}
        {expanded && (
          <button
            type="button"
            aria-label={
              isCollapsed
                ? "Expand imagery results"
                : "Collapse imagery results"
            }
            aria-expanded={!isCollapsed}
            aria-controls={contentId}
            onClick={() => setIsCollapsed((value) => !value)}
            className="lg:hidden flex items-center justify-center size-8 text-grey hover:text-dark"
          >
            <ChevronDownIcon
              className={cn("size-4", isCollapsed && "rotate-180")}
            />
          </button>
        )}
        <button
          type="button"
          aria-label="Close imagery results"
          onClick={onClose}
          className="flex items-center justify-center size-8 text-grey hover:text-dark shrink-0"
        >
          <CloseIcon className="w-4 h-4" />
        </button>
      </div>

      <div
        id={contentId}
        className={
          expanded
            ? "imagery-results__content"
            : "flex flex-col flex-1 min-h-0 overflow-hidden"
        }
      >
        <div
          className={cn(
            "px-3 pb-2 flex flex-wrap items-center gap-2 shrink-0",
            !expanded && "md:flex-row flex-col",
            isPhone && "hidden",
          )}
        >
          <FilterSelect
            label="Filter by date"
            value={dateFilter}
            options={IMAGERY_DATE_OPTIONS}
            onChange={setDateFilter}
          />
          <FilterSelect
            label="Filter by resolution"
            value={resolutionFilter}
            options={IMAGERY_RESOLUTION_PRESETS}
            onChange={setResolutionFilter}
          />
          <FilterSelect
            label="Filter by provider"
            value={providerFilter}
            options={PROVIDER_OPTIONS}
            onChange={setProviderFilter}
          />
        </div>

        <div
          className={cn(
            "flex-1 min-h-0 overflow-y-auto scrollable",
            isPhone ? "px-0 pb-24" : "px-3 pb-16",
          )}
        >
          {searchError && (
            <p role="alert" className="mb-2 text-xs text-dark">
              {searchError}{" "}
              <button
                type="button"
                onClick={onRetrySearch}
                className="font-semibold text-primary underline"
              >
                Try again
              </button>
            </p>
          )}
          {searchError && filtered.length === 0 ? null : !loading &&
            filtered.length === 0 ? (
            <ImageriesEmptyState
              content={
                images.length === 0
                  ? "No imagery available in this area."
                  : "No imagery matches the selected filters."
              }
            />
          ) : (
            <div
              className={cn(
                "grid gap-2",
                expanded || isPhone
                  ? "grid-cols-2"
                  : "grid-cols-1 md:grid-cols-2",
              )}
            >
              {filtered.map((item) => (
                <ImageryCard
                  key={imageryItemKey(item)}
                  item={item}
                  isSelected={isSameItem(selectedItem, item)}
                  isExpanded={expandedItem?.id === item.id}
                  isPreviewSource={previewSourceId === item.id}
                  onPrepareExpand={preparePreview}
                  onExpand={setExpandedItem}
                  onSelect={(clicked) => {
                    const next = isSameItem(selectedItem, clicked)
                      ? null
                      : clicked;
                    onSelect(next);
                    if (expanded && next) setIsCollapsed(true);
                  }}
                />
              ))}
            </div>
          )}
        </div>
      </div>
    </aside>
  );
};

const ImageriesEmptyState = ({ content }: { content: string }) => {
  return (
    <div className="h-full flex justify-center gap-3 flex-col items-center border rounded-md border-gray-border ">
      <EmptyGridIcon />
      <h3 className="text-xs text-grey">{content}</h3>
    </div>
  );
};

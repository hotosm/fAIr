import { ENVS } from "@/config/env";
import { DropdownPlacement, SHOELACE_SIZES } from "@/enums";
import { DropDown } from "@/components/ui/dropdown";
import { useDropdownMenu } from "@/hooks/use-dropdown-menu";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Map as MapLibreMap } from "maplibre-gl";

import { BBOX } from "@/types";
import { ImagerySourceToggle } from "@/features/try-fair/components/imagery/choose-imagery-source";
import { useEffect, useRef, useState } from "react";
import {
  AppliedCustomImagery,
  CustomImageryForm,
} from "@/features/try-fair/components/imagery/custom-imagery-form";
import {
  OamImageryMap,
  SelectedCell,
} from "@/features/try-fair/components/imagery/oam-imagery-map";
import {
  GeocodeResult,
  getImageryEvents,
  getImageryTileJSONUrl,
  type ImageryEvent,
  OAMImageryItem,
  searchImagery,
  searchImageryByEvent,
} from "@/features/try-fair/api/hot-imagery";
import { useQuery } from "@tanstack/react-query";
import { OAMImageryPanel } from "@/features/try-fair/components/imagery/imagery-search-panel";
import { ImagerySelection } from "@/features/try-fair/types/imagery-types";
import { cn, showErrorToast } from "@/utils";
import { LocationSearch } from "./location-search";
import { CheckIcon, ChevronDownIcon, CloseIcon } from "@/components/ui/icons";
import "./imagery-selector.css";
import { GeoJSONInputPanel } from "./geojson-input-panel";
import type { PreviewArea } from "./model-input-preview-map";
import type {
  GeoJSONInput,
  GeoJSONSource,
} from "@/features/try-fair/utils/model-inputs";
import useScreenSize from "@/hooks/use-screen-size";
import {
  useRecentImageries,
  type RecentImageryEntry,
} from "@/features/try-fair/hooks/use-recent-imageries";
import { RecentImageriesList } from "@/features/try-fair/components/model-picker/recent-imageries-list";

export enum ImagerySource {
  OPEN_AERIAL_MAP = "openAerialMap",
  CUSTOM = "custom",
}

/**
 * "Imagery/location to map" dialog. Lets the user pick imagery either by
 * browsing OpenAerialMap (search + footprints + preview, backed by
 * imagery.hotosm.org) or by providing a custom XYZ/TMS tile server URL.
 */
export const ImageryLocationDialog = ({
  isOpened,
  closeDialog,
  onApply,
  onBackToModelPicker,
  isCustomImageryEnabled = true,
  isEventFilterEnabled = true,
  inputTabs,
  onApplyGeoJSON,
  label,
  area = null,
  previewArea,
  previewImageryUrl,
  appliedImagery = null,
}: {
  isOpened: boolean;
  closeDialog: () => void;
  /** `inputName` is the input tab the imagery was chosen in, if tabs are shown. */
  onApply: (selection: ImagerySelection, inputName?: string) => void;
  onBackToModelPicker?: () => void;
  isCustomImageryEnabled?: boolean;
  isEventFilterEnabled?: boolean;
  /** One tab per model input; the imagery picked applies to the open tab. */
  inputTabs?: ImageryInputTab[];
  onApplyGeoJSON?: (key: string, source: GeoJSONSource) => void;
  label?: string;
  area?: BBOX | null;
  /** The imagery already applied when there are no tabs; each tab carries its own. */
  appliedImagery?: ImagerySelection | null;
  previewArea?: PreviewArea;
  previewImageryUrl?: string;
}) => {
  const [activeInput, setActiveInput] = useState<string | undefined>();
  // A tab name left from another model's inputs falls back to the first tab.
  const inputName = inputTabs?.some((tab) => tab.name === activeInput)
    ? activeInput
    : inputTabs?.[0]?.name;
  const activeTab = inputTabs?.find((tab) => tab.name === inputName);
  const geoJSONTab = activeTab?.geoJSON;
  // Choices kept while walking the tabs, applied together from the last one.
  const [drafts, setDrafts] = useState<Record<string, InputDraft>>({});
  const draft = inputName ? drafts[inputName] : undefined;
  const applied = inputTabs
    ? draft && "imagery" in draft
      ? draft.imagery
      : (activeTab?.imagery ?? null)
    : appliedImagery;
  const mainTab = inputTabs?.find((tab) => !tab.geoJSON);
  const mainPick = mainTab && drafts[mainTab.name];
  const pickedImagery =
    mainPick &&
    "imagery" in mainPick &&
    mainPick.imagery.tileUrl !== mainTab.imagery?.tileUrl
      ? mainPick.imagery
      : null;
  // The area moves with a new main image once it is applied, unless the image already covers it.
  const pickedBounds = pickedImagery?.bounds;
  const areaPending = Boolean(
    pickedBounds &&
    area &&
    (area[0] < pickedBounds[0] ||
      area[1] < pickedBounds[1] ||
      area[2] > pickedBounds[2] ||
      area[3] > pickedBounds[3]),
  );
  const tabIndex = inputTabs?.findIndex((tab) => tab.name === inputName) ?? 0;
  const isLastTab = !inputTabs || tabIndex === inputTabs.length - 1;
  const advance = (choice?: InputDraft) => {
    const kept =
      choice && inputName ? { ...drafts, [inputName]: choice } : drafts;
    if (inputTabs && !isLastTab) {
      setDrafts(kept);
      setActiveInput(inputTabs[tabIndex + 1].name);
      return;
    }
    if (!inputTabs && choice && "imagery" in choice)
      onApply(choice.imagery, inputName);
    // A new main image clears the other imagery inputs, so those left as they were are applied again after it.
    const mainDraft = mainTab && kept[mainTab.name];
    const mainChanged = Boolean(
      mainDraft &&
      "imagery" in mainDraft &&
      mainDraft.imagery.tileUrl !== mainTab.imagery?.tileUrl,
    );
    for (const tab of inputTabs ?? []) {
      const tabDraft = kept[tab.name];
      if (!tabDraft) {
        if (mainChanged && tab.imagery) onApply(tab.imagery, tab.name);
        continue;
      }
      if ("geoJSON" in tabDraft) onApplyGeoJSON?.(tab.name, tabDraft.geoJSON);
      else onApply(tabDraft.imagery, tab.name);
    }
    if (onBackToModelPicker) onBackToModelPicker();
    else closeDialog();
  };
  const dialogLabel = label ?? (inputTabs ? "Model input" : "Imagery to map");
  const [source, setSource] = useState<ImagerySource>(
    ImagerySource.OPEN_AERIAL_MAP,
  );
  const [selectedCell, setSelectedCell] = useState<SelectedCell | null>(null);
  // A picked disaster event lists its images in place of a cell's.
  const [event, setEvent] = useState<ImageryEvent>();
  const listOpen = Boolean(selectedCell || event);
  const [previewContainer, setPreviewContainer] =
    useState<HTMLDivElement | null>(null);
  const { isSmallViewport } = useScreenSize();
  const [cellImages, setCellImages] = useState<OAMImageryItem[]>([]);
  const [cellLoading, setCellLoading] = useState<boolean>(false);
  const { recentImageries: allRecent, clearRecentImageries } =
    useRecentImageries();
  // Basic mode doesn't allow custom imagery, so Recent leaves it out there too.
  const recentImageries = isCustomImageryEnabled
    ? allRecent
    : allRecent.filter(
        (entry) => entry.selection.source !== ImagerySource.CUSTOM,
      );
  const [showRecent, setShowRecent] = useState(false);
  const [recentPick, setRecentPick] = useState<RecentImageryEntry | null>(null);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [searchAttempt, setSearchAttempt] = useState(0);
  const [selectedItem, setSelectedItem] = useState<OAMImageryItem | null>(null);
  const [appliedCustomImagery, setAppliedCustomImagery] =
    useState<AppliedCustomImagery | null>(null);
  const [customDraft, setCustomDraft] = useState<AppliedCustomImagery | null>(
    null,
  );
  // The search box's text, which also filters an open image list.
  const [listFilter, setListFilter] = useState("");
  const [actionsTarget, setActionsTarget] = useState<HTMLDivElement | null>(
    null,
  );
  const mapRef = useRef<MapLibreMap | null>(null);
  const searchAbortRef = useRef<AbortController | null>(null);
  const { data: events = [], error: eventsError } = useQuery({
    queryKey: ["imagery-events"],
    queryFn: getImageryEvents,
    enabled: isOpened && isEventFilterEnabled,
    staleTime: Infinity,
  });

  useEffect(() => {
    if (isOpened) return;
    setListFilter("");
    setDrafts({});
  }, [isOpened]);

  // Each open and each tab starts from that input's draft, or else from what it has applied.
  useEffect(() => {
    if (!isOpened) return;
    const isCustom = applied?.source === ImagerySource.CUSTOM;
    setSource(isCustom ? ImagerySource.CUSTOM : ImagerySource.OPEN_AERIAL_MAP);
    setAppliedCustomImagery(
      isCustom
        ? {
            tileUrl: applied.tileUrl,
            tileServiceType: applied.tileServiceType,
            bounds: applied.bounds,
          }
        : null,
    );
    setEvent(undefined);
    setShowRecent(false);
    setRecentPick(null);
    setSelectedCell(
      applied?.source === ImagerySource.OPEN_AERIAL_MAP
        ? {
            bbox: applied.item.bbox,
            count: 1,
            geometry: applied.item.geometry,
            picked: applied.item,
          }
        : null,
    );
  }, [isOpened, inputName, applied]);

  useEffect(() => {
    if (eventsError)
      showErrorToast(
        eventsError,
        "Couldn't load the disaster events. Reload the page to try again.",
      );
  }, [eventsError]);

  useEffect(() => {
    if (!isCustomImageryEnabled && source === ImagerySource.CUSTOM) {
      setSource(ImagerySource.OPEN_AERIAL_MAP);
    }
  }, [isCustomImageryEnabled, source]);

  // Fetch the imagery of the picked event, or inside the selected grid cell.
  useEffect(() => {
    searchAbortRef.current?.abort();
    setSelectedItem(null);
    setSearchError(null);
    if (!selectedCell && !event) {
      setCellImages([]);
      return;
    }
    const controller = new AbortController();
    searchAbortRef.current = controller;
    setCellLoading(true);
    (selectedCell
      ? searchImagery({ bbox: selectedCell.bbox, signal: controller.signal })
      : searchImageryByEvent(event as ImageryEvent, controller.signal)
    )
      .then((items) => {
        if (controller.signal.aborted) return;
        if (event && items.length > 0)
          mapRef.current?.fitBounds(
            items
              .map((item) => item.bbox)
              .reduce((a, b) => [
                Math.min(a[0], b[0]),
                Math.min(a[1], b[1]),
                Math.max(a[2], b[2]),
                Math.max(a[3], b[3]),
              ]) as BBOX,
            { padding: 40 },
          );
        const picked = selectedCell?.picked;
        if (!picked) {
          setCellImages(items);
          return;
        }
        setCellImages([
          picked,
          ...items.filter(
            (item) =>
              item.id !== picked.id || item.collection !== picked.collection,
          ),
        ]);
        setSelectedItem(picked);
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        setSearchError(
          event
            ? "Couldn't load the imagery for this event."
            : "Couldn't load the imagery in this area.",
        );
        // A failed search still keeps an image picked by name, such as the applied one.
        const picked = selectedCell?.picked;
        setCellImages(picked ? [picked] : []);
        setSelectedItem(picked ?? null);
      })
      .finally(() => {
        if (!controller.signal.aborted) setCellLoading(false);
      });
    return () => controller.abort();
  }, [selectedCell, event, searchAttempt]);

  const oamSelection = (item: OAMImageryItem): ImagerySelection => ({
    source: ImagerySource.OPEN_AERIAL_MAP,
    item,
    // The map renders this URL, so it must be the bounded TileJSON. MapLibre
    // reads its bounds/minzoom and only requests tiles that exist. The bare
    // XYZ template is unbounded and floods the map with 404s (tiles outside
    // the image footprint), leaving it blank. The backend still receives the
    // XYZ template separately via `predictionImageUri`.
    tileUrl: getImageryTileJSONUrl(item.id, item.assetName, item.collection),
    bounds: item.bbox,
  });

  // Frame a picked search suggestion.
  const handlePick = (result: GeocodeResult) => {
    mapRef.current?.fitBounds(result.bbox as BBOX, { padding: 40 });
  };
  const selectCell = (cell: SelectedCell | null) => {
    setEvent(undefined);
    setSelectedCell(cell);
  };
  const handlePickImagery = (item: OAMImageryItem) => {
    selectCell({
      bbox: item.bbox,
      count: 1,
      geometry: item.geometry,
      picked: item,
    });
  };
  const { onDropdownHide, dropdownRef } = useDropdownMenu();
  const eventOptions = [{ title: "All events", url: "" }, ...events];
  const eventSelect = isEventFilterEnabled && (
    <DropDown
      ref={dropdownRef}
      placement={DropdownPlacement.BOTTOM_START}
      disableCheveronIcon
      className="w-full min-w-0 sm:flex-1"
      triggerComponent={
        <button
          type="button"
          aria-haspopup="menu"
          aria-label={`Event: ${event?.title ?? "All events"}`}
          className="flex h-10 w-full items-center justify-between gap-2 rounded-[55px] bg-white px-4 shadow-md transition-colors hover:bg-light-gray"
        >
          <span className="truncate text-sm text-dark">
            {event?.title ?? "All events"}
          </span>
          <ChevronDownIcon className="h-2 w-4 shrink-0 text-dark" />
        </button>
      }
    >
      <div className="max-h-80 w-[min(360px,90vw)] overflow-y-auto rounded-lg bg-white p-1">
        {eventOptions.map(({ title, url }) => (
          <button
            key={url}
            type="button"
            aria-current={(event?.url ?? "") === url || undefined}
            onClick={() => {
              setSelectedCell(null);
              setEvent(events.find((option) => option.url === url));
              onDropdownHide();
            }}
            className={cn(
              "w-full rounded-md px-2 py-2 text-left text-sm text-dark transition-colors hover:bg-light-gray",
              (event?.url ?? "") === url && "bg-light-gray",
            )}
          >
            {title}
          </button>
        ))}
      </div>
    </DropDown>
  );
  // With an image list open, clearing only resets its filter, so the view stays.
  const handleClearSearch = () => {
    if (listOpen) return;
    setSelectedItem(null);
    mapRef.current?.flyTo({ center: [0, 20], zoom: 1.4 });
  };
  const isOAM = source === ImagerySource.OPEN_AERIAL_MAP;
  // The selected image or the custom form's imagery is the open tab's choice, unless it is already applied there.
  const pending: ImagerySelection | null = geoJSONTab
    ? null
    : showRecent
      ? recentPick && recentPick.tileUrl !== applied?.tileUrl
        ? recentPick.selection
        : null
      : isOAM
        ? selectedItem &&
          !(
            applied?.source === ImagerySource.OPEN_AERIAL_MAP &&
            applied.item.id === selectedItem.id &&
            applied.item.collection === selectedItem.collection
          )
          ? oamSelection(selectedItem)
          : null
        : customDraft &&
            (customDraft.tileUrl !== appliedCustomImagery?.tileUrl ||
              customDraft.area)
          ? { source: ImagerySource.CUSTOM, ...customDraft }
          : null;
  const isChosen = (tab: ImageryInputTab) =>
    tab.optional ||
    Boolean(tab.geoJSON) ||
    Boolean(drafts[tab.name] ?? tab.imagery) ||
    (tab.name === inputName && pending !== null);
  const tabsReady = !inputTabs || !isLastTab || inputTabs.every(isChosen);
  // Custom imagery needs a valid URL in its form; a required tab needs a choice.
  const canAdvance =
    tabsReady &&
    (showRecent || isOAM || customDraft !== null) &&
    (activeTab ? isChosen(activeTab) : Boolean(pending || applied));
  const submitContent = isLastTab ? (
    <>
      <CheckIcon className="size-3" />
      Apply
    </>
  ) : (
    <>
      Next
      <ChevronDownIcon className="size-3 -rotate-90" />
    </>
  );
  const geoJSONPanel = geoJSONTab && (
    <GeoJSONInputPanel
      key={`${geoJSONTab.input.key}-${JSON.stringify(draft ?? geoJSONTab.value)}`}
      input={geoJSONTab.input}
      value={draft && "geoJSON" in draft ? draft.geoJSON : geoJSONTab.value}
      onApply={(source) => advance({ geoJSON: source })}
      submitLabel={submitContent}
      disabled={!tabsReady}
      actionsTarget={actionsTarget}
      bbox={areaPending ? (pickedBounds ?? null) : area}
      area={areaPending ? undefined : previewArea}
      areaPending={areaPending}
      imageryUrl={pickedImagery?.tileUrl ?? previewImageryUrl}
    />
  );
  const openTab = (name: string) => {
    if (pending && inputName)
      setDrafts({ ...drafts, [inputName]: { imagery: pending } });
    setActiveInput(name);
  };
  // GeoJSON tabs put their own submit button in here; it floats over the map, list or preview.
  const floatingActions = (className: string) => (
    <div
      ref={setActionsTarget}
      className={cn(
        "pointer-events-none z-[60] flex justify-end [&>*]:pointer-events-auto",
        className,
      )}
    >
      {!geoJSONTab && (
        <div>
          <Button
            size="medium"
            rounded
            fontSize="12px"
            disabled={!canAdvance}
            onClick={() => advance(pending ? { imagery: pending } : undefined)}
          >
            {submitContent}
          </Button>
        </div>
      )}
    </div>
  );
  const recentOption =
    recentImageries.length > 0
      ? { selected: showRecent, onSelect: () => setShowRecent(true) }
      : undefined;
  // The expanded header also lays out one column fewer without the toggle.
  const showSourceToggle =
    (isCustomImageryEnabled || Boolean(recentOption)) && !geoJSONTab;
  const recentList = (
    <RecentImageriesList
      recentImageries={recentImageries}
      currentTileUrl={recentPick?.tileUrl ?? applied?.tileUrl ?? null}
      onSelectRecent={setRecentPick}
      onBack={() => setShowRecent(false)}
      onClear={() => {
        clearRecentImageries();
        setShowRecent(false);
      }}
    />
  );
  // On phones the image list covers the map with its own Back (to the map),
  // so the Back to the model picker is hidden meanwhile.
  const showBackToModelPicker =
    Boolean(onBackToModelPicker) && !(isSmallViewport && listOpen);
  if (!ENVS.EXPANDED_IMAGERY_SELECTOR) {
    return (
      <Dialog
        label={dialogLabel}
        isOpened={isOpened}
        closeDialog={closeDialog}
        borderRadius="rounded"
        size={SHOELACE_SIZES.LARGE}
      >
        {isOpened && (
          // Positioned so the enlarged image preview centres over it.
          <div
            ref={setPreviewContainer}
            className="relative flex flex-col gap-4"
          >
            {showBackToModelPicker && (
              <button
                type="button"
                onClick={onBackToModelPicker}
                className="text-primary mt-1 mb-3 flex items-center gap-1 text-sm font-medium"
              >
                <ChevronDownIcon className="size-3 rotate-90" />
                Back
              </button>
            )}
            {inputTabs && inputName && (
              <ImageryInputTabs
                tabs={inputTabs}
                value={inputName}
                onChange={openTab}
                className="sm:-mt-4"
              />
            )}
            {/* From md up every input tab shares the imagery tab's height (map plus source toggle), so switching tabs never resizes the dialog. */}
            <div
              className={cn(
                "flex flex-col gap-4",
                inputTabs && "md:h-[min(676px,calc(92vh_-_200px))] md:min-h-0",
              )}
            >
              {geoJSONPanel}
              {showSourceToggle && (
                <div className={cn("shrink-0", !inputTabs && "sm:-mt-4")}>
                  <ImagerySourceToggle
                    value={source}
                    isCustomImageryEnabled={isCustomImageryEnabled}
                    recent={recentOption}
                    onChange={(next) => {
                      setShowRecent(false);
                      setSource(next);
                      // Custom imagery unmounts the search box and its text, so the filter goes too.
                      setListFilter("");
                    }}
                  />
                </div>
              )}

              <div
                className={cn(
                  "relative w-full rounded-lg overflow-hidden",
                  inputTabs && "md:!h-auto md:min-h-0 md:flex-1",
                  geoJSONTab && "hidden",
                )}
                // Phones fit the input tabs row above the map.
                style={{
                  height: `min(620px, calc(92vh - ${inputTabs ? 245 : 185}px))`,
                }}
              >
                <div className={cn("absolute inset-0", !isOAM && "invisible")}>
                  <OamImageryMap
                    highlightGeometry={
                      selectedCell && !selectedItem
                        ? selectedCell.geometry
                        : null
                    }
                    selectedItem={selectedItem}
                    onCellSelect={selectCell}
                    onMapReady={(map) => {
                      mapRef.current = map;
                    }}
                  />
                </div>
                {isOAM ? (
                  <>
                    <div
                      className={cn(
                        // Phones: the search spans the map up to the zoom
                        // controls; wider screens centre it between them.
                        "absolute top-3 left-3 right-14 z-30 flex flex-col gap-2 sm:top-4 sm:flex-row sm:items-center sm:justify-center sm:right-auto sm:left-1/2 sm:-translate-x-1/2 sm:w-[calc(100%-128px)] sm:max-w-[640px]",
                        // Small screens: it sits above the full-screen image list it filters, at its left edge.
                        isSmallViewport &&
                          listOpen &&
                          "left-0 right-0 z-50 sm:left-0 sm:right-0 sm:w-auto sm:max-w-none sm:translate-x-0",
                      )}
                    >
                      <LocationSearch
                        onPick={handlePick}
                        onPickImagery={handlePickImagery}
                        onClear={handleClearSearch}
                        onQueryChange={setListFilter}
                      />
                      {eventSelect}
                    </div>

                    <OAMImageryPanel
                      cellSelected={listOpen}
                      images={cellImages}
                      loading={cellLoading}
                      searchError={searchError}
                      onRetrySearch={() => setSearchAttempt((n) => n + 1)}
                      selectedItem={selectedItem}
                      onSelect={setSelectedItem}
                      onClose={() => selectCell(null)}
                      previewContainer={previewContainer}
                      nameFilter={listFilter}
                    />
                  </>
                ) : (
                  <div className="absolute inset-0 bg-white">
                    <CustomImageryForm
                      key={`${inputName}-${appliedCustomImagery?.tileUrl}`}
                      applied={appliedCustomImagery}
                      area={area}
                      onChange={setCustomDraft}
                    />
                  </div>
                )}
                {showRecent && (
                  <div className="absolute inset-0 z-50 bg-white p-3">
                    {recentList}
                  </div>
                )}
              </div>
              {/* Sticky, so it stays in view while the dialog scrolls; the negative margin cancels its height and the gap. */}
              {floatingActions(
                cn(
                  "sticky bottom-0 -mt-20 h-16 shrink-0 items-end p-3 pb-9",
                  // Clears MapLibre's attribution, which wraps to two lines on a phone-width map.
                  isOAM &&
                    !geoJSONTab &&
                    !listOpen &&
                    !showRecent &&
                    "max-md:-mt-28 max-md:h-24 max-md:pb-16",
                  isOAM && listOpen && !showRecent && "max-md:pr-0",
                ),
              )}
            </div>
          </div>
        )}
      </Dialog>
    );
  }

  return (
    <Dialog
      label={dialogLabel}
      isOpened={isOpened}
      closeDialog={closeDialog}
      className="imagery-dialog"
      noHeader
      noPadding
      preventClose
    >
      {isOpened && (
        <div className="imagery-selector">
          <header
            className={cn(
              "imagery-selector__header",
              !showSourceToggle && "imagery-selector__header--single-source",
            )}
          >
            <div className="flex items-center gap-3 min-w-0">
              {onBackToModelPicker && (
                <button
                  type="button"
                  onClick={onBackToModelPicker}
                  className="flex items-center gap-1 text-sm font-medium text-primary shrink-0 py-2"
                >
                  <ChevronDownIcon className="size-3 rotate-90" />
                  Back
                </button>
              )}
              <div className="min-w-0">
                <h2 className="text-dark text-base font-semibold">
                  {dialogLabel}
                </h2>
              </div>
            </div>
            {showSourceToggle && (
              <div className="imagery-selector__tabs">
                <ImagerySourceToggle
                  expanded
                  value={source}
                  isCustomImageryEnabled={isCustomImageryEnabled}
                  recent={recentOption}
                  onChange={(next) => {
                    setShowRecent(false);
                    setSource(next);
                  }}
                />
              </div>
            )}
            <button
              type="button"
              aria-label="Close"
              onClick={closeDialog}
              className="flex items-center justify-center size-10 rounded-lg text-grey hover:bg-off-white hover:text-dark"
            >
              <CloseIcon className="size-5" />
            </button>
          </header>

          {inputTabs && inputName && (
            <div className="px-4 pt-3">
              <ImageryInputTabs
                tabs={inputTabs}
                value={inputName}
                onChange={openTab}
              />
            </div>
          )}
          {geoJSONPanel && (
            <div className="flex min-h-0 flex-1 flex-col px-4 py-6">
              {geoJSONPanel}
            </div>
          )}
          <div
            className={cn(
              "imagery-selector__workspace",
              geoJSONTab && "hidden",
            )}
          >
            {showRecent && (
              <div className="flex min-h-0 flex-1 flex-col p-4">
                {recentList}
              </div>
            )}
            <div
              className={cn(
                "imagery-selector__oam",
                (!isOAM || showRecent) && "hidden",
              )}
            >
              <div className="imagery-selector__map">
                <OamImageryMap
                  highlightGeometry={
                    selectedCell && !selectedItem ? selectedCell.geometry : null
                  }
                  selectedItem={selectedItem}
                  onCellSelect={selectCell}
                  onMapReady={(map) => {
                    mapRef.current = map;
                  }}
                />
                <div
                  className={cn(
                    "absolute top-4 left-1/2 -translate-x-1/2 w-[calc(100%-128px)] max-w-[640px] z-30 flex items-center justify-center gap-2",
                  )}
                >
                  <LocationSearch
                    onPick={handlePick}
                    onPickImagery={handlePickImagery}
                    onClear={handleClearSearch}
                    onQueryChange={setListFilter}
                  />
                  {eventSelect}
                </div>
              </div>
              <OAMImageryPanel
                expanded
                cellSelected={listOpen}
                images={cellImages}
                loading={cellLoading}
                searchError={searchError}
                onRetrySearch={() => setSearchAttempt((n) => n + 1)}
                selectedItem={selectedItem}
                onSelect={setSelectedItem}
                onClose={() => selectCell(null)}
                nameFilter={listFilter}
              />
            </div>
            {!isOAM && !showRecent && (
              <CustomImageryForm
                key={`${inputName}-${appliedCustomImagery?.tileUrl}`}
                expanded
                applied={appliedCustomImagery}
                area={area}
                onChange={setCustomDraft}
              />
            )}
          </div>
          {floatingActions("absolute bottom-0 right-0 p-4 pb-9")}
        </div>
      )}
    </Dialog>
  );
};

type InputDraft = { imagery: ImagerySelection } | { geoJSON: GeoJSONSource };

export type ImageryInputTab = {
  name: string;
  label: string;
  optional: boolean;
  imagery?: ImagerySelection | null;
  geoJSON?: { input: GeoJSONInput; value: GeoJSONSource };
};

/** Tabs that pick which model input is being set. */
const ImageryInputTabs = ({
  tabs,
  value,
  onChange,
  className,
}: {
  tabs: ImageryInputTab[];
  value: string;
  onChange: (name: string) => void;
  /** Spacing from the dialog title, as the description has when there are no tabs. */
  className?: string;
}) => (
  <div
    role="tablist"
    aria-label="Model input"
    className={cn(
      "flex items-stretch rounded-lg bg-off-white p-1 gap-1 w-full mx-auto shrink-0",
      tabs.length > 2 ? "max-w-[900px]" : "max-w-[560px]",
      className,
    )}
  >
    {tabs.map((tab) => {
      const isSelected = tab.name === value;
      return (
        <button
          key={tab.name}
          type="button"
          role="tab"
          aria-selected={isSelected}
          onClick={() => onChange(tab.name)}
          className={cn(
            "flex flex-1 min-w-0 flex-wrap items-center justify-center gap-x-2 gap-y-1 px-3 py-2 rounded-md border text-sm text-center transition-colors",
            isSelected
              ? "border-gray-border bg-white text-dark shadow-sm font-semibold"
              : "border-transparent text-grey hover:text-dark",
          )}
        >
          <span className="break-words">
            {tab.label}
            {/* Required inputs are marked as required form fields are (see FormLabel). */}
            {!tab.optional && (
              <>
                {" "}
                <small className="text-primary text-xl leading-none">*</small>
              </>
            )}
          </span>
        </button>
      );
    })}
  </div>
);

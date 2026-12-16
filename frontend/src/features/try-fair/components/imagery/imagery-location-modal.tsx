import { ENVS } from "@/config/env";
import { SHOELACE_SIZES } from "@/enums";
import { Divider } from "@/components/ui/divider";
import { Dialog } from "@/components/ui/dialog";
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
  getImageryTileJSONUrl,
  OAMImageryItem,
  searchImagery,
} from "@/features/try-fair/api/hot-imagery";
import { OAMImageryPanel } from "@/features/try-fair/components/imagery/imagery-search-panel";
import { ImagerySelection } from "@/features/try-fair/types/imagery-types";
import { cn } from "@/utils";
import { LocationSearch } from "./location-search";
import { ChevronDownIcon, CloseIcon } from "@/components/ui/icons";
import "./imagery-selector.css";
import useScreenSize from "@/hooks/use-screen-size";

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
  inputTabs,
}: {
  isOpened: boolean;
  closeDialog: () => void;
  /** `inputName` is the input tab the imagery was chosen in, if tabs are shown. */
  onApply: (selection: ImagerySelection, inputName?: string) => void;
  onBackToModelPicker?: () => void;
  isCustomImageryEnabled?: boolean;
  /** One tab per model input; the imagery picked applies to the open tab. */
  inputTabs?: ImageryInputTab[];
}) => {
  const [activeInput, setActiveInput] = useState<string | undefined>();
  // A tab name left from another model's inputs falls back to the first tab.
  const inputName = inputTabs?.some((tab) => tab.name === activeInput)
    ? activeInput
    : inputTabs?.[0]?.name;
  const [source, setSource] = useState<ImagerySource>(
    ImagerySource.OPEN_AERIAL_MAP,
  );
  const [selectedCell, setSelectedCell] = useState<SelectedCell | null>(null);
  const [previewContainer, setPreviewContainer] =
    useState<HTMLDivElement | null>(null);
  const { isSmallViewport } = useScreenSize();
  const [cellImages, setCellImages] = useState<OAMImageryItem[]>([]);
  const [cellLoading, setCellLoading] = useState<boolean>(false);
  const [selectedItem, setSelectedItem] = useState<OAMImageryItem | null>(null);
  const [appliedCustomImagery, setAppliedCustomImagery] =
    useState<AppliedCustomImagery | null>(null);
  const [showSearch, setShowSearch] = useState<boolean>(true);
  const mapRef = useRef<MapLibreMap | null>(null);
  const searchAbortRef = useRef<AbortController | null>(null);
  // An image picked in one tab must not carry over to another input.
  const handleInputChange = (name: string) => {
    setActiveInput(name);
    setSelectedItem(null);
    setAppliedCustomImagery(null);
  };

  useEffect(() => {
    if (!isCustomImageryEnabled && source === ImagerySource.CUSTOM) {
      setSource(ImagerySource.OPEN_AERIAL_MAP);
    }
  }, [isCustomImageryEnabled, source]);

  // Fetch the imagery inside the selected grid cell.
  useEffect(() => {
    searchAbortRef.current?.abort();
    setSelectedItem(null);
    if (!selectedCell) {
      setCellImages([]);
      return;
    }
    const controller = new AbortController();
    searchAbortRef.current = controller;
    setCellLoading(true);
    searchImagery({ bbox: selectedCell.bbox, signal: controller.signal })
      .then((items) => {
        if (!controller.signal.aborted) setCellImages(items);
      })
      .catch(() => {
        if (!controller.signal.aborted) setCellImages([]);
      })
      .finally(() => {
        if (!controller.signal.aborted) setCellLoading(false);
      });
    return () => controller.abort();
  }, [selectedCell]);

  const handleApplyOAMItem = () => {
    if (!selectedItem) return;
    onApply(
      {
        source: ImagerySource.OPEN_AERIAL_MAP,
        item: selectedItem,
        // The map renders this URL, so it must be the bounded TileJSON. MapLibre
        // reads its bounds/minzoom and only requests tiles that exist. The bare
        // XYZ template is unbounded and floods the map with 404s (tiles outside
        // the image footprint), leaving it blank. The backend still receives the
        // XYZ template separately via `predictionImageUri`.
        tileUrl: getImageryTileJSONUrl(selectedItem.id, selectedItem.assetName),
        bounds: selectedItem.bbox,
      },
      inputName,
    );
    if (onBackToModelPicker) {
      onBackToModelPicker();
    } else {
      closeDialog();
    }
  };

  const handleApplyCustomImagery = (imagery: AppliedCustomImagery) => {
    setAppliedCustomImagery(imagery);
    onApply(
      {
        source: ImagerySource.CUSTOM,
        tileUrl: imagery.tileUrl,
        tileServiceType: imagery.tileServiceType,
        bounds: imagery.bounds,
      },
      inputName,
    );
    onBackToModelPicker?.();
  };
  // Frame a picked search suggestion.
  const handlePick = (result: GeocodeResult) => {
    mapRef.current?.fitBounds(result.bbox as BBOX, { padding: 40 });
  };
  // Clearing the search returns to the world coverage view and clears/closes the panel.
  const handleClearSearch = () => {
    setSelectedCell(null);
    setSelectedItem(null);
    mapRef.current?.flyTo({ center: [0, 20], zoom: 1.4 });
  };
  const isOAM = source === ImagerySource.OPEN_AERIAL_MAP;
  // On phones the image list covers the map with its own Back (to the map),
  // so the Back to the model picker is hidden meanwhile.
  const showBackToModelPicker =
    Boolean(onBackToModelPicker) && !(isSmallViewport && selectedCell);
  if (!ENVS.EXPANDED_IMAGERY_SELECTOR) {
    return (
      <Dialog
        label="Imagery to map"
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
            {/* Phones go straight to the map, as in the mobile design. */}
            <p className="text-grey text-sm w-full md:w-1/2 -mt-6 shrink-0 hidden sm:block">
              {isCustomImageryEnabled
                ? "Select an imagery source to preview and map your location. Choose imagery from OpenAerialMap or enter a custom tile server URL."
                : "Search OpenAerialMap, preview available imagery, and select an image to start mapping."}
            </p>
            {inputTabs && inputName && (
              <ImageryInputTabs
                tabs={inputTabs}
                value={inputName}
                onChange={handleInputChange}
              />
            )}
            {isCustomImageryEnabled && (
              <div className="shrink-0">
                <ImagerySourceToggle value={source} onChange={setSource} />
                {!isOAM && <Divider />}
              </div>
            )}

            <div
              className="relative w-full rounded-lg overflow-hidden"
              style={{ height: "min(620px, calc(92vh - 220px))" }}
            >
              <div className={cn("absolute inset-0", !isOAM && "invisible")}>
                <OamImageryMap
                  highlightGeometry={
                    selectedCell && !selectedItem ? selectedCell.geometry : null
                  }
                  selectedItem={selectedItem}
                  onCellSelect={setSelectedCell}
                  searchIconTooltipContent={
                    showSearch ? "Hide search bar" : "Show search bar"
                  }
                  onMapReady={(map) => {
                    mapRef.current = map;
                  }}
                  onToggleSearch={() => setShowSearch((prev) => !prev)}
                />
              </div>
              {isOAM ? (
                <>
                  <div
                    className={cn(
                      // Phones: the search spans the map up to the zoom
                      // controls; wider screens centre it between them.
                      "absolute top-3 left-3 right-14 z-30 transition-opacity duration-200 sm:top-4 sm:right-auto sm:left-1/2 sm:-translate-x-1/2 sm:w-[calc(100%-128px)] sm:max-w-[384px]",
                      !showSearch && "opacity-0 pointer-events-none invisible",
                    )}
                  >
                    <LocationSearch
                      onPick={handlePick}
                      onClear={handleClearSearch}
                      onClose={() => setShowSearch(false)}
                    />
                  </div>

                  <OAMImageryPanel
                    cellSelected={!!selectedCell}
                    images={cellImages}
                    loading={cellLoading}
                    selectedItem={selectedItem}
                    onSelect={setSelectedItem}
                    onClose={() => setSelectedCell(null)}
                    handleApplyOAMItem={handleApplyOAMItem}
                    previewContainer={previewContainer}
                  />
                </>
              ) : (
                <div className="absolute inset-0 bg-white">
                  <CustomImageryForm
                    applied={appliedCustomImagery}
                    onApply={handleApplyCustomImagery}
                  />
                </div>
              )}
            </div>
          </div>
        )}
      </Dialog>
    );
  }

  return (
    <Dialog
      label="Imagery to map"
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
              !isCustomImageryEnabled &&
                "imagery-selector__header--single-source",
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
                  Choose imagery
                </h2>
                <p className="text-grey text-xs hidden xl:block">
                  {isCustomImageryEnabled
                    ? "Choose OpenAerialMap or custom imagery to start mapping."
                    : "Search OpenAerialMap, preview available imagery, and start mapping."}
                </p>
              </div>
            </div>
            {isCustomImageryEnabled && (
              <div className="imagery-selector__tabs">
                <ImagerySourceToggle
                  expanded
                  value={source}
                  onChange={setSource}
                />
              </div>
            )}
            <button
              type="button"
              aria-label="Close imagery selector"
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
                onChange={handleInputChange}
              />
            </div>
          )}
          <div className="imagery-selector__workspace">
            <div className={cn("imagery-selector__oam", !isOAM && "hidden")}>
              <div className="imagery-selector__map">
                <OamImageryMap
                  highlightGeometry={
                    selectedCell && !selectedItem ? selectedCell.geometry : null
                  }
                  selectedItem={selectedItem}
                  onCellSelect={setSelectedCell}
                  searchIconTooltipContent={
                    showSearch ? "Hide search bar" : "Show search bar"
                  }
                  onMapReady={(map) => {
                    mapRef.current = map;
                  }}
                  onToggleSearch={() => setShowSearch((prev) => !prev)}
                />
                <div
                  className={cn(
                    "absolute top-4 left-1/2 -translate-x-1/2 w-[calc(100%-128px)] max-w-[384px] z-30",
                    !showSearch && "hidden",
                  )}
                >
                  <LocationSearch
                    onPick={handlePick}
                    onClear={handleClearSearch}
                    onClose={() => setShowSearch(false)}
                  />
                </div>
                {!selectedCell && (
                  <p className="imagery-selector__map-hint">
                    Select a highlighted area to browse available imagery.
                  </p>
                )}
              </div>
              <OAMImageryPanel
                expanded
                cellSelected={!!selectedCell}
                images={cellImages}
                loading={cellLoading}
                selectedItem={selectedItem}
                onSelect={setSelectedItem}
                onClose={() => setSelectedCell(null)}
                handleApplyOAMItem={handleApplyOAMItem}
              />
              {!selectedCell && (
                <aside className="imagery-selector__intro">
                  <span className="text-primary text-xs font-semibold uppercase tracking-wide">
                    OpenAerialMap
                  </span>
                  <h3 className="text-dark text-xl font-semibold mt-3">
                    Find imagery for your area
                  </h3>
                  <p className="text-grey text-sm mt-3 leading-relaxed">
                    Search for a place or explore the map. Highlighted areas
                    show where imagery is available.
                  </p>
                  <ol className="mt-6 space-y-4 text-sm text-dark list-decimal pl-5">
                    <li>Select an area on the map.</li>
                    <li>Choose an image to preview its coverage.</li>
                    <li>
                      Select <strong>Use this image</strong> to continue.
                    </li>
                  </ol>
                </aside>
              )}
            </div>
            {!isOAM && (
              <CustomImageryForm
                expanded
                applied={appliedCustomImagery}
                onApply={handleApplyCustomImagery}
              />
            )}
          </div>
        </div>
      )}
    </Dialog>
  );
};

export type ImageryInputTab = {
  name: string;
  label: string;
  optional: boolean;
  chosen: boolean;
};

/** Tabs that pick which model input the chosen imagery is for. */
const ImageryInputTabs = ({
  tabs,
  value,
  onChange,
}: {
  tabs: ImageryInputTab[];
  value: string;
  onChange: (name: string) => void;
}) => (
  <div
    role="tablist"
    aria-label="Imagery input"
    className="flex items-center rounded-lg bg-off-white p-1 gap-1 w-full max-w-[560px] mx-auto shrink-0"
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
            "flex flex-1 min-w-0 items-center justify-center gap-2 px-3 py-2 rounded-md border text-sm transition-colors",
            isSelected
              ? "border-gray-border bg-white text-dark shadow-sm font-semibold"
              : "border-transparent text-grey hover:text-dark",
          )}
        >
          <span className="truncate">{tab.label}</span>
          {(tab.optional || tab.chosen) && (
            <span className="shrink-0 rounded-full border border-gray-border px-2 text-xs font-normal text-grey">
              {tab.chosen ? "chosen" : "optional"}
            </span>
          )}
        </button>
      );
    })}
  </div>
);

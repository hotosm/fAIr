import { AreaFromFile } from "@/features/try-fair/utils/aoi-file";
import { MAP_LARGE_AREA_MAX_TILES } from "@/config";
import { MapComponent } from "@/components/map";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/form";
import {
  ChevronDownIcon,
  DeleteIcon,
  InfoIcon,
  UploadIcon,
} from "@/components/ui/icons";
import { FeatureCheckIcon } from "@/components/ui/icons/feature-check-icon";
import useScreenSize from "@/hooks/use-screen-size";
import { DrawIcon } from "@/components/ui/icons/draw-icon";
import { PictureIcon } from "@/components/ui/icons/picture-icon";
import { ControlsPosition, DrawingModes, SHOELACE_SIZES } from "@/enums";
import {
  AOITab,
  useMapLargeArea,
} from "@/features/try-fair/hooks/use-map-large-area";
import { BBOX, Feature, IconProps } from "@/types";
import { cn, formatAreaInAppropriateUnit } from "@/utils";
import { ToolTip } from "@/components/ui/tooltip";
import "./map-large-area-modal.css";
import { RadioDot } from "@/features/try-fair/components/model-picker/model-picker-badges";
import { useEffect, useRef, useState } from "react";
import {
  ModelInputRow,
  type ModelInputSummary,
} from "@/features/try-fair/components/model-input-row";

// ── Tabs ────────────────────────────────────────────────────────────────────────

const TABS: { value: AOITab; label: string; Icon: React.FC<IconProps> }[] = [
  { value: "draw", label: "Draw area", Icon: DrawIcon },
  { value: "whole", label: "Whole imagery", Icon: PictureIcon },
  { value: "upload", label: "Upload area", Icon: UploadIcon },
];

// Phones: the area options are a dropdown, Whole imagery first.
const PHONE_OPTIONS: {
  value: AOITab;
  label: string;
  Icon: React.FC<IconProps>;
}[] = [
  { value: "whole", label: "Whole imagery", Icon: PictureIcon },
  { value: "draw", label: "Draw area", Icon: DrawIcon },
  { value: "upload", label: "Upload area", Icon: UploadIcon },
];

const AOIDropdown = ({
  value,
  onChange,
  isWholeAreaDisabled,
  hasImageryExtent,
}: {
  value: AOITab;
  onChange: (value: AOITab) => void;
  isWholeAreaDisabled: boolean;
  hasImageryExtent: boolean;
}) => {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const current =
    PHONE_OPTIONS.find((option) => option.value === value) ?? PHONE_OPTIONS[0];

  // Close on a press outside the dropdown.
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open]);

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`Area: ${current.label}`}
        onClick={() => setOpen((prev) => !prev)}
        className="flex w-full items-center justify-between gap-2 rounded-lg border border-[#E4E4E4] bg-[#F7F9FB] px-4 py-3 text-sm text-dark"
      >
        <span className="flex min-w-0 items-center gap-2">
          <current.Icon className="size-4 shrink-0" />
          <span className="truncate">{current.label}</span>
        </span>
        <ChevronDownIcon
          className={cn("h-2 w-4 shrink-0", open && "rotate-180")}
        />
      </button>
      {open && (
        <ul
          role="listbox"
          aria-label="Area"
          className="absolute inset-x-0 top-full z-30 mt-2 flex flex-col rounded-lg border border-[#E4E4E4] bg-white py-2 shadow-lg"
        >
          {PHONE_OPTIONS.map(({ value: optionValue, label, Icon }) => {
            const disabled = optionValue === "whole" && isWholeAreaDisabled;
            const selected = optionValue === value;
            return (
              <li key={optionValue}>
                <button
                  type="button"
                  role="option"
                  aria-selected={selected}
                  disabled={disabled}
                  onClick={() => {
                    onChange(optionValue);
                    setOpen(false);
                  }}
                  className="flex w-full items-center justify-between gap-2 px-4 py-3 text-left text-sm text-dark disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <span className="flex min-w-0 flex-col">
                    <span className="flex items-center gap-2">
                      <Icon className="size-4 shrink-0" />
                      {label}
                    </span>
                    {disabled && (
                      <span className="pl-6 text-xs text-grey">
                        {hasImageryExtent
                          ? `Over the ${MAP_LARGE_AREA_MAX_TILES.toLocaleString()}-tile limit`
                          : "Imagery extent unknown"}
                      </span>
                    )}
                  </span>
                  {selected && <FeatureCheckIcon className="size-4 shrink-0" />}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
};

const MapLargeAreaContent = ({
  isOpened,
  tileServerURL,
  imageryBounds,
  imageryFootprint,
  onSubmit,
  closeDialog,
  modelInput,
  onChangeModelInput,
  initialArea,
  viewBounds,
}: {
  isOpened: boolean;
  tileServerURL?: string;
  imageryBounds?: BBOX | null;
  imageryFootprint?: GeoJSON.MultiPolygon | null;
  onSubmit: () => void;
  closeDialog: () => void;
  modelInput?: ModelInputSummary;
  onChangeModelInput?: (aoi: Feature | null) => void;
  initialArea?: AreaFromFile | null;
  viewBounds?: BBOX | null;
}) => {
  const {
    mapContainerRef,
    map,
    drawingMode,
    setDrawingMode,
    terraDraw,
    activeTab,
    selectedAOI,
    uploadedFileName,
    fileInputRef,
    isSubmittingMapLargeArea,
    submitStage,
    description,
    setDescription,
    handleTabChange,
    handleFileChange,
    handleClearArea,
    handleEnableDrawing,
    handleSubmit,
    isWholeAreaDisabled,
    hasImageryExtent,
    frameImagery,
    zoom,
    selectedTileCount,
    selectedSquareMeters,
  } = useMapLargeArea({
    isOpened,
    initialArea,
    viewBounds,
    imageryBounds,
    imageryFootprint,
    tileServerURL,
    onSubmit,
    closeDialog,
  });
  const { isSmallViewport } = useScreenSize();
  const isOverTileLimit = (selectedTileCount ?? 0) > MAP_LARGE_AREA_MAX_TILES;

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <p className="text-grey text-sm">
        fAIr maps the area in the background. Find the results in Map Requests.
      </p>
      {/* Dynamic instruction based on active tab (not on phones, as in the
          mobile design). */}
      <p className="text-grey text-sm hidden sm:block">
        {activeTab === "whole"
          ? "Check the imagery outline on the map, then name the request and send it."
          : activeTab === "draw"
            ? "Click on the map to add points, then double-click to finish."
            : "Upload a GeoJSON file of your area. Check its outline on the map before you send it."}
      </p>

      {/* Hidden file input for native OS file selection */}
      <input
        type="file"
        ref={fileInputRef}
        accept=".geojson,.json"
        className="hidden"
        onChange={handleFileChange}
      />

      {/* Header Tabs (a dropdown on phones) */}
      {isSmallViewport ? (
        <AOIDropdown
          value={activeTab}
          onChange={handleTabChange}
          isWholeAreaDisabled={isWholeAreaDisabled}
          hasImageryExtent={hasImageryExtent}
        />
      ) : (
        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,12rem),1fr))] border border-gray-border gap-2 w-full p-1.5 rounded-lg bg-white">
          {TABS.map(({ value, label, Icon }) => {
            const disabled = value === "whole" && isWholeAreaDisabled;
            const tabButton = (
              <button
                type="button"
                disabled={disabled}
                onClick={() => handleTabChange(value)}
                className={cn(
                  "h-full w-full p-3 gap-2 text-dark rounded-lg flex items-center justify-between min-w-0 transition-colors",
                  activeTab === value
                    ? "bg-secondary border-[#D63F4080] border"
                    : "bg-off-white",
                  disabled && "opacity-40 cursor-not-allowed",
                )}
              >
                <div className="flex items-center gap-1.5 min-w-0">
                  <Icon className="size-4 shrink-0 text-dark" />
                  <span className="text-xs leading-tight">{label}</span>
                </div>
                <RadioDot selected={activeTab === value} />
              </button>
            );

            return disabled ? (
              <ToolTip
                key={value}
                content={
                  hasImageryExtent
                    ? `The imagery covers more than ${MAP_LARGE_AREA_MAX_TILES.toLocaleString()} tiles at zoom ${zoom}. Draw or upload a smaller area, or lower the resolution.`
                    : "This imagery doesn't say where it covers. Draw or upload the area."
                }
              >
                {tabButton}
              </ToolTip>
            ) : (
              <div key={value} className="min-w-0">
                {tabButton}
              </div>
            );
          })}
        </div>
      )}

      {/* Map Container */}
      <div className="map-area-preview relative shrink-0 rounded-lg overflow-hidden w-full z-10 border border-gray-border">
        <MapComponent
          map={map}
          terraDraw={terraDraw}
          setDrawingMode={setDrawingMode}
          drawingMode={drawingMode}
          mapContainerRef={mapContainerRef}
          tileServiceURL={tileServerURL}
          onTileServiceFitToBounds={frameImagery}
          zoomControls={true}
          controlsPosition={ControlsPosition.TOP_LEFT}
          extraControls={
            activeTab === "draw" ? (
              <ToolTip
                content={
                  drawingMode === DrawingModes.POLYGON
                    ? "Double-click to finish."
                    : "Draw a new area."
                }
                placement={undefined}
              >
                <button
                  type="button"
                  onClick={() => {
                    if (drawingMode === DrawingModes.POLYGON) return;
                    handleEnableDrawing();
                  }}
                  aria-label="Enable drawing mode"
                  className={cn(
                    "size-[38px] p-2  border flex items-center justify-center transition-colors",
                    drawingMode === DrawingModes.POLYGON
                      ? "bg-primary text-white border-primary cursor-default"
                      : "bg-white text-dark   cursor-pointer",
                  )}
                >
                  <DrawIcon className="size-4" />
                </button>
              </ToolTip>
            ) : undefined
          }
        />

        {/* Selected AOI Status Floating Badge (Top Right) */}
        {selectedAOI && (
          <div className="absolute top-4 right-4 max-w-[calc(100%-5rem)] z-20 bg-white/95  border border-border-gray rounded-full max-md:rounded-2xl px-3.5 py-1.5 shadow-sm flex items-center gap-2 text-xs  text-grey">
            {activeTab === "whole" ? (
              <PictureIcon className="w-4 h-4 shrink-0 text-dark" />
            ) : activeTab === "draw" ? (
              <DrawIcon className="w-4 h-4 shrink-0 text-dark" />
            ) : (
              <UploadIcon className="w-4 h-4 shrink-0 text-dark" />
            )}
            <span className="flex min-w-0 flex-col md:flex-row md:gap-2">
              <span
                className="min-w-0 truncate"
                title={uploadedFileName || undefined}
              >
                {activeTab === "upload"
                  ? uploadedFileName || "Uploaded area"
                  : activeTab === "draw"
                    ? "Drawn area"
                    : "Whole imagery"}
              </span>
              <span className="md:shrink-0 md:whitespace-nowrap">
                {formatAreaInAppropriateUnit(selectedSquareMeters)},{" "}
                <span
                  className={cn(
                    isOverTileLimit && "font-semibold text-primary",
                  )}
                >
                  {selectedTileCount?.toLocaleString()}
                </span>{" "}
                of {MAP_LARGE_AREA_MAX_TILES.toLocaleString()} tiles at zoom{" "}
                {zoom}
              </span>
            </span>
            {activeTab !== "whole" && (
              <ToolTip
                content={
                  activeTab === "draw"
                    ? "Delete drawn area"
                    : "Delete uploaded area"
                }
              >
                <button
                  type="button"
                  onClick={handleClearArea}
                  className="ml-1 shrink-0 text-primary hover:text-primary transition-colors p-1 rounded-full"
                  title="Delete area"
                >
                  <DeleteIcon className="w-4 h-4" />
                </button>
              </ToolTip>
            )}
          </div>
        )}
      </div>

      {modelInput && (
        <div className="flex flex-col gap-2">
          <p className="text-dark text-sm font-medium sm:font-semibold">
            Model input
          </p>
          <ModelInputRow
            summary={modelInput}
            onChange={() => onChangeModelInput?.(selectedAOI)}
          />
        </div>
      )}

      {/* Footer Controls */}
      <div className="flex flex-col gap-1">
        {/* Label row */}
        <div className="flex items-center gap-1.5">
          <label className="text-dark text-sm font-medium sm:font-semibold">
            Request name
          </label>
          <ToolTip
            content="A name to find this request in Map Requests."
            pinOnClick
          >
            <button
              type="button"
              className="text-grey hover:text-primary transition-colors"
              aria-label="Request name info"
            >
              <InfoIcon className="size-4" />
            </button>
          </ToolTip>
        </div>
        {/* Input */}
        <Input
          value={description}
          handleInput={(e) => {
            if (e.target.value.length <= 50) setDescription(e.target.value);
          }}
          placeholder="Enter a request name"
          size={SHOELACE_SIZES.MEDIUM}
          className="w-full"
          showBorder
          maxLength={50}
        />
        {/* Phones: the counter, then a full-width Submit below it. */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center justify-between gap-3 sm:contents">
            <p className="text-grey text-xs">{description.length}/50</p>
            {submitStage && (
              <p role="status" className="text-grey text-xs sm:ml-auto">
                {submitStage}…
              </p>
            )}
          </div>
          <Button
            capitalize={false}
            className={cn("shrink-0", isSmallViewport ? "!w-full" : "!w-fit")}
            fontSize="13px"
            size="medium"
            disabled={
              !selectedAOI ||
              !description.trim() ||
              isSubmittingMapLargeArea ||
              isOverTileLimit
            }
            spinner={isSubmittingMapLargeArea}
            onClick={handleSubmit}
            rounded
          >
            Send request
          </Button>
        </div>
      </div>
    </div>
  );
};

export const MapLargeAreaModal = ({
  isOpened,
  closeDialog,
  tileServerURL,
  imageryBounds,
  imageryFootprint = null,
  onSubmit,
  modelInput,
  onChangeModelInput,
  initialArea,
  viewBounds,
}: {
  isOpened: boolean;
  closeDialog: () => void;
  tileServerURL?: string;
  imageryBounds: BBOX | null;
  /** The traced outline of the imagery, sent for Whole imagery once it loads. */
  imageryFootprint?: GeoJSON.MultiPolygon | null;
  onSubmit: () => void;
  modelInput?: ModelInputSummary;
  onChangeModelInput?: (aoi: Feature | null) => void;
  initialArea?: AreaFromFile | null;
  viewBounds?: BBOX | null;
}) => {
  const [hasOpened, setHasOpened] = useState(false);
  useEffect(() => {
    if (isOpened) setHasOpened(true);
  }, [isOpened]);

  return (
    <Dialog
      label="Request larger area"
      className="map-area-dialog"
      isOpened={isOpened}
      preventClose
      closeDialog={closeDialog}
      size={SHOELACE_SIZES.MEDIUM}
    >
      {(isOpened || hasOpened) && (
        <MapLargeAreaContent
          isOpened={isOpened}
          tileServerURL={tileServerURL}
          imageryBounds={imageryBounds}
          imageryFootprint={imageryFootprint}
          onSubmit={onSubmit}
          closeDialog={closeDialog}
          modelInput={modelInput}
          onChangeModelInput={onChangeModelInput}
          initialArea={initialArea}
          viewBounds={viewBounds}
        />
      )}
    </Dialog>
  );
};

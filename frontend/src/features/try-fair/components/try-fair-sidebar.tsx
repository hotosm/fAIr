import {
  ModelInputRow,
  type ModelInputSummary,
} from "@/features/try-fair/components/model-input-row";
import {
  DropdownPlacement,
  ToolTipPlacement,
  TryFairMapOutputType,
  TryFairResolution,
} from "@/enums";
import { ModelPicker } from "@/features/try-fair/components/model-picker-modal";
import { TRY_FAIR_PAGE_CONTENT } from "@/constants/ui-contents/try-fair-contents";
import { Button } from "@/components/ui/button";
import { MapPlayIcon, MapStopIcon } from "@/components/ui/icons/map-play-icon";
import { ParametersIcon } from "@/components/ui/icons/parameters-icon";
import { GridIcon } from "@/components/ui/icons/grid-icon";
import { ButtonVariant } from "@/enums";

import {
  CONFIDENCE_PRESETS,
  getConfidencePreset,
  getModelZoom,
  groundSizePerPixel,
  hasPolygonOutput,
  outputTypesFor,
  RESOLUTIONS,
  TRY_FAIR_RESOLUTION_ZOOM,
} from "@/features/try-fair/utils/common";
import { getTileZoomForResolution } from "@/features/try-fair/utils/tile-math";
import {
  BaseModelStacItem,
  InferenceParam,
} from "@/features/try-fair/api/stac";
import { cn } from "@/utils";
import useScreenSize from "@/hooks/use-screen-size";
import { CheckIcon, RefreshIcon } from "@/components/ui/icons";
import type { PredictStage } from "@/features/try-fair/hooks/use-fair-predict";
import { ToolTip } from "@/components/ui/tooltip";
import { useTryFairParams } from "@/features/try-fair/hooks/use-try-fair-params";
import { AdvancedModelPicker } from "@/features/try-fair/components/model-picker/advanced-model-picker-dialog";
import { Spinner } from "@/components/ui/spinner";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Dialog } from "@/components/ui/dialog";
import {
  MapUnavailableNotice,
  type MapUnavailableReason,
} from "@/features/try-fair/components/map-unavailable-notice";
import { InfoTip } from "@/features/try-fair/components/info-tip";
import { AdvancedSettingsPanel } from "@/features/try-fair/components/advanced-settings-panel";
import type { AdvancedSettings } from "@/features/try-fair/hooks/use-try-fair-params";
import { DropDown } from "@/components/ui/dropdown";
import type { SlDropdownType } from "@/types";
import { useAuth } from "@/app/providers/auth-provider";

type TryFairSidebarProps = {
  selectedModel: BaseModelStacItem | null;
  models: BaseModelStacItem[];
  modelsLoading: boolean;
  onSelectModel: (model: BaseModelStacItem) => void;
  outputType: TryFairMapOutputType;
  onOutputTypeChange: (type: TryFairMapOutputType) => void;
  resolution: TryFairResolution | number;
  onResolutionChange: (resolution: TryFairResolution | number) => void;
  /** Latitude the zoom chip measures ground size at: the prediction area, else the model's sample. */
  groundLatitude: number | null;
  inferenceParams: InferenceParam[];
  paramValues: Record<string, number | string | boolean>;
  onParamChange: (key: string, value: number | string | boolean) => void;
  onApplyAdvancedSettings: (settings: AdvancedSettings) => void;
  onResetParameters: () => void;
  isParametersDefault: boolean;
  onMap: () => void;
  onCancelPrediction: () => void;
  isPredicting: boolean;
  predictStages: PredictStage[];
  isMapButtonDisabled: boolean;
  isMapped: boolean;
  /** Set when Map is off because there's no model to map with. */
  mapUnavailableReason?: MapUnavailableReason | null;
  /** The feature being mapped, for the "no model" notice. */
  featureLabel?: string;
  className?: string;
  openMobileModelPickerDialog?: () => void;
  openAdvancedModelPickerDialog?: () => void;
  modelInput?: ModelInputSummary;
  onChangeModelInput?: () => void;
};

export const TryFairSidebar = ({
  selectedModel,
  models,
  modelsLoading,
  onSelectModel,
  outputType,
  onOutputTypeChange,
  resolution,
  onResolutionChange,
  groundLatitude,
  inferenceParams,
  paramValues,
  onParamChange,
  onApplyAdvancedSettings,
  onResetParameters,
  isParametersDefault,
  onMap,
  onCancelPrediction,
  isPredicting,
  predictStages,
  isMapButtonDisabled,
  isMapped,
  mapUnavailableReason = null,
  featureLabel = "",
  className,
  openMobileModelPickerDialog,
  openAdvancedModelPickerDialog,
  modelInput,
  onChangeModelInput,
}: TryFairSidebarProps) => {
  const { isSmallViewport } = useScreenSize();
  const { mappingMode } = useTryFairParams();
  const { isAuthenticated } = useAuth();
  const advancedSettingsDropdownRef = useRef<SlDropdownType>(null);
  const [isAdvancedSheetOpen, setIsAdvancedSheetOpen] = useState(false);
  const [isMappedNoteShown, setIsMappedNoteShown] = useState(false);
  useEffect(() => {
    if (!isMappedNoteShown) return;
    const hideNote = setTimeout(() => setIsMappedNoteShown(false), 3000);
    return () => clearTimeout(hideNote);
  }, [isMappedNoteShown]);
  // A new key remounts the panel, which discards unapplied edits on close and on predict.
  const [advancedSettingsClosings, setAdvancedSettingsClosings] = useState(0);
  const advancedSettingsKey = `${selectedModel?.id}-${advancedSettingsClosings}-${isPredicting}`;
  const discardAdvancedSettings = () =>
    setAdvancedSettingsClosings((count) => count + 1);
  const isAdvancedMode = isAuthenticated && mappingMode === "advanced";
  const modelInputLabel = isAdvancedMode ? "Model input" : "Imagery";

  const supportsPolygon = selectedModel
    ? hasPolygonOutput(selectedModel)
    : true;
  const confidenceParam = inferenceParams.find(
    (param) => param.key === "confidence_threshold",
  );
  const confidenceValue = Number(
    paramValues.confidence_threshold ?? confidenceParam?.spec.default ?? 0.7,
  );
  const confidencePreset = getConfidencePreset(confidenceValue);
  const modelZoom = getModelZoom(selectedModel);
  const zoom = getTileZoomForResolution(resolution);
  const isOutOfRange = (preset: TryFairResolution) =>
    TRY_FAIR_RESOLUTION_ZOOM[preset] < modelZoom.min ||
    TRY_FAIR_RESOLUTION_ZOOM[preset] > modelZoom.max;
  // Tips open over the map on desktop, so they cover none of the panel.
  const tipPlacement = isSmallViewport
    ? ToolTipPlacement.TOP
    : ToolTipPlacement.RIGHT;
  const advancedSettingsTriggerClassName =
    "flex w-full items-center justify-between text-left text-xs text-dark disabled:cursor-not-allowed disabled:opacity-50";

  return (
    <div
      className={cn(
        "relative bg-white rounded-lg flex flex-col space-y-4 p-2 sm:px-3 sm:py-4 shadow-lg w-[300px] overflow-visible",
        className,
      )}
    >
      <div className="flex items-stretch bg-gray-white border-[#687075] border rounded-lg overflow-hidden">
        <div
          data-tour="model"
          onClick={isPredicting ? undefined : openMobileModelPickerDialog}
          className={cn(
            "flex-1 min-w-0 flex items-center",
            isPredicting
              ? "cursor-not-allowed opacity-60"
              : "cursor-pointer hover:bg-black/[0.02] transition-colors",
            "pl-2.5 pr-2 py-2 rounded-l-lg",
          )}
        >
          <ModelPicker
            selectedModel={selectedModel}
            onSelect={onSelectModel}
            models={models}
            disabled={isPredicting}
            loading={modelsLoading}
            openMobileDialog={openMobileModelPickerDialog}
            noSamples={mapUnavailableReason === "no-samples"}
          />
        </div>

        {/* Vertical divider */}
        <div className="w-px my-2 bg-gray-border shrink-0" />

        <div
          data-tour="map"
          className="flex items-center gap-2 p-2.5"
          // A disabled button sends no click, but its pointerup still reaches here.
          onPointerUp={(event) =>
            event.pointerType !== "mouse" &&
            isMapped &&
            !isPredicting &&
            setIsMappedNoteShown(true)
          }
        >
          {isPredicting ? (
            <>
              <Button
                type="button"
                size="medium"
                rounded
                className="flex gap-2 items-center"
                variant={ButtonVariant.TERTIARY}
                onClick={onCancelPrediction}
                fontSize="12px"
              >
                <MapStopIcon className="size-4" />
                Stop
              </Button>
            </>
          ) : (
            <ToolTip
              content={
                isMapped
                  ? TRY_FAIR_PAGE_CONTENT.sidebar.mapButtonUpToDate
                  : null
              }
              pinned={isMappedNoteShown}
              placement={tipPlacement}
              distance={isSmallViewport ? undefined : 28}
              className={isSmallViewport ? undefined : "[--max-width:24rem]"}
            >
              <Button
                type="button"
                size="medium"
                className="flex gap-2 items-center"
                rounded
                onClick={onMap}
                disabled={isMapButtonDisabled}
                fontSize="12px"
              >
                <MapPlayIcon className="size-4" />
                Map
              </Button>
            </ToolTip>
          )}
        </div>
      </div>

      {isPredicting && (
        <ol
          aria-label="Mapping progress"
          aria-live="polite"
          className="flex flex-col gap-2"
        >
          {predictStages.map((stage) => (
            <li
              key={stage.key}
              className={cn(
                "flex items-center gap-2 text-xs",
                stage.pending
                  ? "text-gray-disabled"
                  : stage.done
                    ? "text-grey"
                    : "text-dark",
              )}
            >
              <span className="flex size-4 shrink-0 items-center justify-center">
                {stage.done ? (
                  <CheckIcon className="size-3.5 text-primary" />
                ) : (
                  !stage.pending && <Spinner style={{ fontSize: "14px" }} />
                )}
              </span>
              {stage.label}
            </li>
          ))}
        </ol>
      )}

      {isMapped && !isPredicting && (
        <p role="status" className="sr-only">
          {TRY_FAIR_PAGE_CONTENT.sidebar.mapButtonUpToDate}
        </p>
      )}

      {mapUnavailableReason === "no-model-chosen" && (
        <p role="status" className="text-xs text-grey">
          Choose a model to start mapping.
        </p>
      )}

      {mapUnavailableReason === "no-model-for-feature" && (
        <MapUnavailableNotice
          featureLabel={featureLabel}
          onOpenModelPicker={openMobileModelPickerDialog}
          isAuthenticated={isAuthenticated}
          isAdvancedMode={isAdvancedMode}
        />
      )}

      {/* ── Model selector (advanced mode only) ── */}
      {isAdvancedMode && (
        <AdvancedModelPicker
          selectedModel={selectedModel}
          disabled={isPredicting}
          loading={modelsLoading}
          openDialog={openAdvancedModelPickerDialog}
        />
      )}

      {modelInput && (
        <div data-tour="imagery">
          <p className="text-dark text-xs mb-2">{modelInputLabel}</p>
          <ModelInputRow
            summary={modelInput}
            label={modelInputLabel}
            onChange={onChangeModelInput}
            disabled={isPredicting}
          />
        </div>
      )}

      <div className="">
        <p className="text-dark text-xs mb-2">
          {TRY_FAIR_PAGE_CONTENT.sidebar.mapOutput.label}
        </p>
        <div className="flex items-center gap-2">
          {outputTypesFor(selectedModel).map(({ type, label, icon }) => {
            const optionDisabled =
              isPredicting ||
              (type === TryFairMapOutputType.POLYGON && !supportsPolygon);
            return (
              <ToolTip key={type} content={label}>
                <button
                  type="button"
                  onClick={() => onOutputTypeChange(type)}
                  disabled={optionDisabled}
                  aria-label={label}
                  className={cn(
                    "flex-1 flex items-center justify-center py-2 rounded-lg disabled:cursor-not-allowed disabled:opacity-40",
                    outputType === type
                      ? "bg-secondary text-primary border-[#D63F4080] border"
                      : "bg-off-white border border-transparent",
                  )}
                >
                  {icon}
                </button>
              </ToolTip>
            );
          })}
        </div>
      </div>

      {/* ── Parameters ── */}
      <div className="p-3 border bg-gray-white rounded-lg border-gray-border space-y-4 flex flex-col">
        {/* Section header */}
        <div className="flex w-full justify-between items-center">
          <div className="flex items-center gap-2">
            <ParametersIcon />
            <p className="text-dark font-bold uppercase text-xs">
              {TRY_FAIR_PAGE_CONTENT.sidebar.parameters.label}
            </p>
            <InfoTip
              label={TRY_FAIR_PAGE_CONTENT.sidebar.parameters.label}
              content={TRY_FAIR_PAGE_CONTENT.sidebar.parameters.info}
              placement={tipPlacement}
            />
          </div>

          <ToolTip content={"Reset Parameters"}>
            <button
              type="button"
              className={`border p-2 rounded-md transition-opacity ${
                isParametersDefault || isPredicting
                  ? "bg-[#F0EFEF] opacity-40 cursor-not-allowed"
                  : "bg-[#F0EFEF] hover:bg-[#E5E4E4]"
              }`}
              aria-label="Reset Parameters"
              disabled={isParametersDefault || isPredicting}
              onClick={onResetParameters}
            >
              <RefreshIcon />
            </button>
          </ToolTip>
        </div>

        {/* Resolution */}
        <div>
          <div className="flex items-center justify-between gap-2 mb-2">
            <div className="flex items-center gap-2">
              <p className="text-dark text-xs font-medium">
                {TRY_FAIR_PAGE_CONTENT.sidebar.parameters.resolution.label}
              </p>
              <InfoTip
                label={
                  TRY_FAIR_PAGE_CONTENT.sidebar.parameters.resolution.label
                }
                content={
                  RESOLUTIONS.some(({ value }) => isOutOfRange(value))
                    ? `${TRY_FAIR_PAGE_CONTENT.sidebar.parameters.resolution.info} This model reads zoom ${modelZoom.min} to ${modelZoom.max}.`
                    : TRY_FAIR_PAGE_CONTENT.sidebar.parameters.resolution.info
                }
                placement={tipPlacement}
              />
            </div>
            {isAdvancedMode &&
              (groundLatitude === null ? (
                <span className="text-grey text-[10px]">Zoom {zoom}</span>
              ) : (
                <ToolTip
                  content={`Each pixel is about ${groundSizePerPixel(zoom, groundLatitude)} on the ground`}
                  placement={tipPlacement}
                  pinOnClick
                >
                  <button
                    type="button"
                    className="text-grey text-[10px] cursor-help"
                  >
                    Zoom {zoom}
                  </button>
                </ToolTip>
              ))}
          </div>

          <div
            role="group"
            aria-label={
              TRY_FAIR_PAGE_CONTENT.sidebar.parameters.resolution.label
            }
            className="flex items-center gap-2"
          >
            {RESOLUTIONS.map(({ value, label, cells }) => {
              const outOfRange = isOutOfRange(value);
              // aria-disabled, not disabled: a disabled button can't take focus, so keyboard users would never see why.
              return (
                <ToolTip
                  key={value}
                  content={
                    outOfRange
                      ? `Not available: this model reads zoom ${modelZoom.min} to ${modelZoom.max}.`
                      : null
                  }
                >
                  <button
                    type="button"
                    disabled={isPredicting}
                    aria-disabled={outOfRange || undefined}
                    aria-pressed={resolution === value}
                    onClick={() => {
                      if (!outOfRange) onResolutionChange(value);
                    }}
                    className={`flex-1 gap-1 flex text-xs items-center justify-center py-2 rounded-lg border ${
                      outOfRange
                        ? "cursor-not-allowed text-gray-disabled border-gray-border [&_svg]:opacity-40"
                        : resolution === value
                          ? "disabled:cursor-wait bg-secondary border-[#D63F4080]"
                          : "disabled:cursor-wait bg-off-white border-transparent"
                    }`}
                  >
                    <GridIcon
                      cells={cells}
                      width={16}
                      height={16}
                      aria-hidden="true"
                    />
                    {label}
                  </button>
                </ToolTip>
              );
            })}
          </div>
        </div>

        {/* Confidence */}
        <div>
          <div className="flex items-center justify-between gap-2 mb-2">
            <div className="flex items-center gap-2">
              <p className="text-dark text-xs font-medium">
                {TRY_FAIR_PAGE_CONTENT.sidebar.parameters.confidence.label}
              </p>
              <InfoTip
                label={
                  TRY_FAIR_PAGE_CONTENT.sidebar.parameters.confidence.label
                }
                content={
                  TRY_FAIR_PAGE_CONTENT.sidebar.parameters.confidence.info
                }
                placement={tipPlacement}
              />
            </div>
            {isAdvancedMode && (
              <span className="text-grey text-[10px]">
                {confidenceValue.toFixed(2)}
              </span>
            )}
          </div>

          <div
            role="group"
            aria-label={
              TRY_FAIR_PAGE_CONTENT.sidebar.parameters.confidence.label
            }
            className="flex items-center gap-2"
          >
            {CONFIDENCE_PRESETS.map(({ value, label, Icon }) => (
              <button
                key={value}
                type="button"
                disabled={isPredicting}
                aria-pressed={confidencePreset === value}
                onClick={() => onParamChange("confidence_threshold", value)}
                className={`flex-1 gap-1 flex disabled:cursor-wait text-xs items-center justify-center py-2 rounded-lg ${
                  confidencePreset === value
                    ? "bg-secondary border-[#D63F4080] border"
                    : "bg-off-white border border-transparent"
                }`}
              >
                <Icon
                  className="w-4 h-auto text-[#141B34]"
                  aria-hidden="true"
                />
                {label}
              </button>
            ))}
          </div>
        </div>

        {isAdvancedMode && isSmallViewport && (
          <>
            <button
              type="button"
              disabled={isPredicting}
              onClick={() => setIsAdvancedSheetOpen(true)}
              className={advancedSettingsTriggerClassName}
            >
              Advanced Settings
              <span className="text-lg leading-none">›</span>
            </button>
            {/* Portalled: the settings sheet moves with a transform, which
                would otherwise trap the dialog inside it. */}
            {createPortal(
              <Dialog
                isOpened={isAdvancedSheetOpen}
                closeDialog={() => {
                  setIsAdvancedSheetOpen(false);
                  discardAdvancedSettings();
                }}
                noHeader
                noPadding
              >
                <AdvancedSettingsPanel
                  key={advancedSettingsKey}
                  closePanel={() => setIsAdvancedSheetOpen(false)}
                  inferenceParams={inferenceParams}
                  paramValues={paramValues}
                  resolution={resolution}
                  modelZoom={getModelZoom(selectedModel)}
                  onApply={(settings) => {
                    onApplyAdvancedSettings(settings);
                    setIsAdvancedSheetOpen(false);
                  }}
                  onReset={onResetParameters}
                  isPredicting={isPredicting}
                  isParametersDefault={isParametersDefault}
                  className="w-full max-h-none rounded-none border-0 shadow-none"
                />
              </Dialog>,
              document.body,
            )}
          </>
        )}

        {isAdvancedMode && !isSmallViewport && (
          <DropDown
            ref={advancedSettingsDropdownRef}
            placement={DropdownPlacement.RIGHT_END}
            distance={20}
            hoist
            disableCheveronIcon
            disabled={isPredicting}
            onDropdownHide={discardAdvancedSettings}
            triggerComponent={
              <button
                type="button"
                disabled={isPredicting}
                className={advancedSettingsTriggerClassName}
              >
                Advanced Settings
                <span className="text-lg leading-none">›</span>
              </button>
            }
          >
            <AdvancedSettingsPanel
              key={advancedSettingsKey}
              closePanel={() => advancedSettingsDropdownRef.current?.hide()}
              inferenceParams={inferenceParams}
              paramValues={paramValues}
              resolution={resolution}
              modelZoom={getModelZoom(selectedModel)}
              onApply={onApplyAdvancedSettings}
              onReset={onResetParameters}
              isPredicting={isPredicting}
              isParametersDefault={isParametersDefault}
            />
          </DropDown>
        )}
      </div>
    </div>
  );
};

import {
  DropdownPlacement,
  TryFairMapOutputType,
  TryFairResolution,
} from "@/enums";
import { ModelPicker } from "@/features/try-fair/components/model-picker-modal";
import { TRY_FAIR_PAGE_CONTENT } from "@/constants/ui-contents/try-fair-contents";
import { APP_TOUR_IDS } from "@/constants/site-tour";
import { Button } from "@/components/ui/button";
import { MapPlayIcon, MapStopIcon } from "@/components/ui/icons/map-play-icon";
import { ParametersIcon } from "@/components/ui/icons/parameters-icon";
import { SnowflakeIcon } from "@/components/ui/icons/snow-flake-icon";
import { GridIcon } from "@/components/ui/icons/grid-icon";
import { FlameIcon } from "@/components/ui/icons/flame-icon";
import { ButtonVariant } from "@/enums";

import {
  getAccuracyLabel,
  getModelZoom,
  hasPolygonOutput,
  outputTypesFor,
  RESOLUTIONS,
} from "@/features/try-fair/utils/common";
import {
  BaseModelStacItem,
  InferenceParam,
} from "@/features/try-fair/api/stac";
import { cn } from "@/utils";
import useScreenSize from "@/hooks/use-screen-size";
import { RefreshIcon } from "@/components/ui/icons";
import { ToolTip } from "@/components/ui/tooltip";
import { useTryFairParams } from "@/features/try-fair/hooks/use-try-fair-params";
import { AdvancedModelPicker } from "@/features/try-fair/components/model-picker/advanced-model-picker-dialog";
import { Spinner } from "@/components/ui/spinner";
import { useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Dialog } from "@/components/ui/dialog";
import {
  MapUnavailableNotice,
  type MapUnavailableReason,
} from "@/features/try-fair/components/map-unavailable-notice";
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
  inferenceParams: InferenceParam[];
  paramValues: Record<string, number | string | boolean>;
  onParamChange: (key: string, value: number | string | boolean) => void;
  onApplyAdvancedSettings: (settings: AdvancedSettings) => void;
  onResetParameters: () => void;
  isParametersDefault: boolean;
  onMap: () => void;
  onCancelPrediction: () => void;
  isPredicting: boolean;
  isMapButtonDisabled: boolean;
  /** Set when Map is off because there's no model to map with. */
  mapUnavailableReason?: MapUnavailableReason | null;
  /** The feature being mapped, for the "no model" notice. */
  featureLabel?: string;
  className?: string;
  openMobileModelPickerDialog?: () => void;
  openAdvancedModelPickerDialog?: () => void;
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
  inferenceParams,
  paramValues,
  onParamChange,
  onApplyAdvancedSettings,
  onResetParameters,
  isParametersDefault,
  onMap,
  onCancelPrediction,
  isPredicting,
  isMapButtonDisabled,
  mapUnavailableReason = null,
  featureLabel = "",
  className,
  openMobileModelPickerDialog,
  openAdvancedModelPickerDialog,
}: TryFairSidebarProps) => {
  const { isSmallViewport } = useScreenSize();
  const { mappingMode } = useTryFairParams();
  const { isAuthenticated } = useAuth();
  const advancedSettingsDropdownRef = useRef<SlDropdownType>(null);
  const [isAdvancedSheetOpen, setIsAdvancedSheetOpen] = useState(false);
  // A new key remounts the panel, which discards unapplied edits on close and on predict.
  const [advancedSettingsClosings, setAdvancedSettingsClosings] = useState(0);
  const advancedSettingsKey = `${selectedModel?.id}-${advancedSettingsClosings}-${isPredicting}`;
  const discardAdvancedSettings = () =>
    setAdvancedSettingsClosings((count) => count + 1);
  const isAdvancedMode = isAuthenticated && mappingMode === "advanced";

  const supportsPolygon = selectedModel
    ? hasPolygonOutput(selectedModel)
    : true;
  const confidenceParam = inferenceParams.find(
    (param) => param.key === "confidence_threshold",
  );
  const confidenceValue = Number(
    paramValues.confidence_threshold ?? confidenceParam?.spec.default ?? 0.7,
  );
  // The Accuracy slider exposes three fixed stops: Low (0.25), Medium (0.5),
  // High (0.75) — driven by min/max/step below rather than the model spec.
  const confidenceMin = 0.25;
  const confidenceMax = 0.75;
  const hasAdvancedSettings = inferenceParams.some(
    ({ key }) => key !== "confidence_threshold",
  );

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
          id={APP_TOUR_IDS.TRY_FAIR_MAP_BUTTON_TOOLTIP}
          className="flex items-center gap-2 p-2.5"
        >
          {isPredicting ? (
            <>
              <Spinner />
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
          )}
        </div>
      </div>

      {mapUnavailableReason === "no-model-for-feature" && (
        <MapUnavailableNotice
          featureLabel={featureLabel}
          onOpenModelPicker={openMobileModelPickerDialog}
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
              <button
                key={type}
                type="button"
                onClick={() => onOutputTypeChange(type)}
                title={label}
                disabled={optionDisabled}
                aria-label={label}
                className={cn(
                  "flex-1 flex items-center justify-center py-2 rounded-lg disabled:cursor-not-allowed disabled:opacity-40",
                  outputType === type
                    ? "bg-secondary text-primary border-[#D63F4080] border"
                    : "bg-off-white",
                )}
              >
                {icon}
              </button>
            );
          })}
        </div>
      </div>

      {/* ── Parameters ── */}
      <div
        id={APP_TOUR_IDS.TRY_FAIR_PARAMETERS}
        className="p-3 border bg-gray-white rounded-lg border-gray-border space-y-4 flex flex-col"
      >
        {/* Section header */}
        <div className="flex w-full justify-between items-center">
          <div className="flex items-center gap-2">
            <ParametersIcon />
            <p className="text-dark font-bold uppercase text-xs">
              {TRY_FAIR_PAGE_CONTENT.sidebar.parameters.label}
            </p>
          </div>

          <ToolTip content={"Reset Parameters"}>
            <button
              type="button"
              className={`border p-2 rounded-md transition-opacity ${
                isParametersDefault || isPredicting
                  ? "bg-[#F0EFEF] opacity-40 cursor-not-allowed"
                  : "bg-[#F0EFEF] hover:bg-[#E5E4E4]"
              }`}
              disabled={isParametersDefault || isPredicting}
              onClick={onResetParameters}
            >
              <RefreshIcon />
            </button>
          </ToolTip>
        </div>

        {/* Description */}
        <div className="flex items-start gap-2">
          <div>
            <p className="text-grey text-xs leading-relaxed">
              {isAdvancedMode
                ? TRY_FAIR_PAGE_CONTENT.sidebar.parameters
                    .advancedModeDescription
                : TRY_FAIR_PAGE_CONTENT.sidebar.parameters.description}{" "}
            </p>
          </div>
        </div>

        {/* Resolution */}
        <div>
          <p className="text-dark text-xs mb-2 font-medium">
            {TRY_FAIR_PAGE_CONTENT.sidebar.parameters.resolution.label}
          </p>

          <div className="flex items-center gap-1">
            {RESOLUTIONS.map(({ value, label, size }) => (
              <button
                key={value}
                type="button"
                disabled={isPredicting}
                onClick={() => onResolutionChange(value)}
                className={`flex-1 gap-1 flex disabled:cursor-wait text-xs items-center justify-center py-2 rounded-lg ${
                  resolution === value
                    ? "bg-secondary border-[#D63F4080] border"
                    : "bg-off-white"
                }`}
              >
                <GridIcon width={size} height={size} />
                {label}
              </button>
            ))}
          </div>
        </div>

        <div>
          <div className="flex items-center gap-2 mb-1.5">
            <p className="text-dark text-xs font-medium">Accuracy</p>
            <span className="text-[#404446] bg-off-white p-1 rounded-md text-xs ">
              {getAccuracyLabel(confidenceValue)}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <SnowflakeIcon />
            <div className="relative flex-1">
              {[50].map((pct) => (
                <div
                  key={pct}
                  className="absolute top-1/2 -translate-y-1/2 w-0.5 h-3 bg-white/80 pointer-events-none z-10"
                  style={{ left: `${pct}%` }}
                />
              ))}
              <input
                type="range"
                min={confidenceMin}
                max={confidenceMax}
                step={0.25}
                disabled={isPredicting}
                // Inverted: the left/min end is High (0.75) and the right/max
                // end is Low (0.25). A range input requires min < max, so we
                // map the raw track position to its mirror around the midpoint.
                value={confidenceMin + confidenceMax - confidenceValue}
                onChange={(e) =>
                  onParamChange(
                    "confidence_threshold",
                    confidenceMin + confidenceMax - parseFloat(e.target.value),
                  )
                }
                className="try-fair-confidence-slider disabled:cursor-wait w-full h-1.5 rounded-full appearance-none cursor-pointer outline-none"
                style={{
                  background: `linear-gradient(90deg, #0088FF 0%, #FF383C 100%)`,
                }}
              />
            </div>
            <FlameIcon />
          </div>
        </div>

        {hasAdvancedSettings && isAdvancedMode && isSmallViewport && (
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

        {hasAdvancedSettings && isAdvancedMode && !isSmallViewport && (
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

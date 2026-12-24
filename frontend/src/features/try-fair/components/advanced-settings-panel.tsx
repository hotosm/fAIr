import type { InferenceParam } from "@/features/try-fair/api/stac";
import { CloseIcon, InfoIcon, RefreshIcon } from "@/components/ui/icons";
// import { RedoIcon, UndoIcon } from "@/components/ui/icons/undo-icon";
import { ToolTip } from "@/components/ui/tooltip";
import { cn } from "@/utils";
import { useState } from "react";
import { TryFairResolution } from "@/enums/try-fair";
import {
  TRY_FAIR_RESOLUTION_ZOOM,
  type ModelZoom,
} from "@/features/try-fair/utils/common";
import { getTileZoomForResolution } from "@/features/try-fair/utils/tile-math";
import type { AdvancedSettings } from "@/features/try-fair/hooks/use-try-fair-params";
import {
  setShowHoverDetails,
  useShowHoverDetails,
} from "@/features/try-fair/hooks/use-show-hover-details";

type AdvancedSettingsPanelProps = {
  closePanel: () => void;
  inferenceParams: InferenceParam[];
  paramValues: Record<string, number | string | boolean>;
  resolution: TryFairResolution | number;
  /** The model's recommended zoom and the range it accepts. */
  modelZoom: ModelZoom;
  onApply: (settings: AdvancedSettings) => void;
  onReset: () => void;
  isPredicting: boolean;
  /** Overrides the floating-card look, e.g. full width inside a mobile sheet. */
  className?: string;
  /** True when the applied values equal the defaults. */
  isParametersDefault: boolean;
};

export const AdvancedSettingsPanel = ({
  closePanel,
  inferenceParams,
  paramValues,
  resolution,
  modelZoom,
  onApply,
  onReset,
  isPredicting,
  className,
  isParametersDefault,
}: AdvancedSettingsPanelProps) => {
  // Surface Confidence (confidence_threshold) here too, first, so it can be set
  // to a precise number; the sidebar only offers three presets.
  const confidenceParam = inferenceParams.find(
    ({ key }) => key === "confidence_threshold",
  );
  const otherParams = inferenceParams.filter(
    ({ key }) => key !== "confidence_threshold",
  );
  // Resolution is a map setting; it isn't sent in the model params.
  const resolutionParam: InferenceParam = {
    key: "resolution",
    value: getTileZoomForResolution(resolution),
    spec: {
      key: "resolution",
      type: "int",
      default: modelZoom.recommended,
      min: modelZoom.min,
      max: modelZoom.max,
      description: `Zoom level the imagery is read at. A higher zoom sees more detail. The Resolution presets Low, Mid and High are ${TRY_FAIR_RESOLUTION_ZOOM[TryFairResolution.LOW]}, ${TRY_FAIR_RESOLUTION_ZOOM[TryFairResolution.MID]} and ${TRY_FAIR_RESOLUTION_ZOOM[TryFairResolution.HIGH]}.`,
    },
  };
  const advancedParams = [
    resolutionParam,
    ...(confidenceParam ? [confidenceParam, ...otherParams] : otherParams),
  ];
  const showHoverDetails = useShowHoverDetails();
  // Edits wait here until Apply. Numbers stay as typed text so "2" on the way to "20" is kept.
  const [draft, setDraft] = useState<Record<string, string | boolean>>({});
  const paramValuesWithResolution = {
    ...paramValues,
    [resolutionParam.key]: resolutionParam.value,
  };
  // A value changed outside the panel, such as a sidebar Resolution preset, replaces its edit.
  const [lastApplied, setLastApplied] = useState(paramValuesWithResolution);
  const changedKeys = Object.keys({
    ...lastApplied,
    ...paramValuesWithResolution,
  }).filter((key) => lastApplied[key] !== paramValuesWithResolution[key]);
  if (changedKeys.length > 0) {
    setLastApplied(paramValuesWithResolution);
    setDraft((current) =>
      Object.fromEntries(
        Object.entries(current).filter(([key]) => !changedKeys.includes(key)),
      ),
    );
  }
  const setDraftValue = (key: string, value: string | boolean) => {
    const spec = advancedParams.find((param) => param.key === key)!.spec;
    const applied = paramValuesWithResolution[key] ?? spec.default;
    setDraft(({ [key]: _, ...rest }) =>
      String(value) === String(applied) ? rest : { ...rest, [key]: value },
    );
  };
  // The slider needs an end; a typed value is only capped by a max the spec declares.
  const numberRange = (spec: InferenceParam["spec"], value: number) => {
    const limit =
      spec.max ?? (spec.key === "confidence_threshold" ? 1 : Infinity);
    return {
      min: spec.min ?? 0,
      max: Number.isFinite(limit) ? limit : Math.max(value * 2, 1),
      limit,
    };
  };
  const parseDraft = (key: string): number | string | boolean | undefined => {
    const text = draft[key];
    const spec = advancedParams.find((param) => param.key === key)?.spec;
    if (typeof text === "boolean" || spec?.type === "str") return text;
    const { min, limit } = numberRange(
      spec!,
      Number(paramValuesWithResolution[key] ?? spec!.default),
    );
    const number = Number(text);
    return text !== "" &&
      Number.isFinite(number) &&
      (spec!.type !== "int" || Number.isInteger(number)) &&
      number >= min &&
      number <= limit
      ? number
      : undefined;
  };
  const draftKeys = Object.keys(draft);
  const invalidKeys = draftKeys.filter((key) => parseDraft(key) === undefined);
  const applyDraft = () => {
    const { [resolutionParam.key]: zoom, ...params } = Object.fromEntries(
      draftKeys.map((key) => [key, parseDraft(key)!]),
    );
    onApply({
      resolution: zoom === undefined ? undefined : Number(zoom),
      params,
    });
    setDraft({});
  };

  return (
    <aside
      className={cn(
        "max-h-[450px] w-[302px] hide-scrollbar overflow-y-auto rounded-[10px] border border-gray-border bg-white p-4 shadow-xl",
        className,
      )}
    >
      <div className="flex flex-col gap-4">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-medium text-dark">Advanced Settings</h2>
          <button
            type="button"
            onClick={closePanel}
            className="rounded p-1 text-dark hover:bg-off-white"
            aria-label="Close advanced settings"
          >
            <CloseIcon className="size-4" />
          </button>
        </div>

        <div className="flex flex-col gap-3.5">
          {advancedParams.map(({ key, spec }) => {
            const value = paramValuesWithResolution[key] ?? spec.default;
            const isConfidence = key === "confidence_threshold";
            const label = isConfidence
              ? "Confidence"
              : key
                  .replace(/[_-]/g, " ")
                  .replace(/\b\w/g, (letter) => letter.toUpperCase());

            if (spec.type === "bool") {
              return (
                <label
                  key={key}
                  className="flex items-center justify-between gap-3 text-xs text-dark"
                >
                  <span className="flex items-center gap-2">
                    {label}
                    <ToolTip content={spec.description} pinOnClick>
                      <button
                        type="button"
                        className="inline-flex"
                        aria-label={`About ${label}`}
                      >
                        <InfoIcon className="size-3 text-grey" />
                      </button>
                    </ToolTip>
                  </span>
                  <span className="relative inline-flex h-4 w-8 items-center">
                    <input
                      type="checkbox"
                      checked={Boolean(draft[key] ?? value)}
                      disabled={isPredicting}
                      onChange={(event) =>
                        setDraftValue(key, event.target.checked)
                      }
                      className="peer sr-only"
                    />
                    <span className="h-4 w-8 rounded-full bg-grey transition-colors peer-checked:bg-[#DF4041] peer-disabled:opacity-50" />
                    <span className="absolute left-0.5 size-3 rounded-full bg-white transition-transform peer-checked:translate-x-4" />
                  </span>
                </label>
              );
            }

            if (spec.type === "str") {
              return (
                <label
                  key={key}
                  className="flex flex-col gap-1.5 text-xs text-dark"
                >
                  <span className="flex items-center gap-2">
                    {label}
                    <ToolTip content={spec.description} pinOnClick>
                      <button
                        type="button"
                        className="inline-flex"
                        aria-label={`About ${label}`}
                      >
                        <InfoIcon className="size-3 text-grey" />
                      </button>
                    </ToolTip>
                  </span>
                  {spec.values?.length ? (
                    <select
                      value={String(draft[key] ?? value)}
                      disabled={isPredicting}
                      onChange={(event) =>
                        setDraftValue(key, event.target.value)
                      }
                      className="h-6 rounded-md border border-gray-border bg-white px-2 text-xs"
                    >
                      {spec.values.map((option) => (
                        <option key={option}>{option}</option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type="text"
                      value={String(draft[key] ?? value)}
                      disabled={isPredicting}
                      onChange={(event) =>
                        setDraftValue(key, event.target.value)
                      }
                      className="h-6 rounded-md border border-gray-border px-2 text-xs"
                    />
                  )}
                </label>
              );
            }

            const { min, max, limit } = numberRange(spec, Number(value));
            const shownText = String(draft[key] ?? value);
            const numericValue =
              (parseDraft(key) as number | undefined) ?? Number(value);
            const step = spec.type === "int" ? 1 : 0.01;
            const progress = Math.min(
              100,
              ((numericValue - min) / (max - min)) * 100,
            );
            const numericPattern =
              spec.type === "int"
                ? min < 0
                  ? /^-?\d*$/
                  : /^\d*$/
                : min < 0
                  ? /^-?\d*\.?\d*$/
                  : /^\d*\.?\d*$/;

            return (
              <div key={key} className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between gap-3 text-xs text-dark">
                  <span className="flex items-center gap-2">
                    {label}
                    <ToolTip content={spec.description} pinOnClick>
                      <button
                        type="button"
                        className="inline-flex"
                        aria-label={`About ${label}`}
                      >
                        <InfoIcon className="size-3 text-grey" />
                      </button>
                    </ToolTip>
                  </span>
                  <input
                    type="text"
                    inputMode={spec.type === "int" ? "numeric" : "decimal"}
                    value={shownText}
                    disabled={isPredicting}
                    aria-invalid={invalidKeys.includes(key)}
                    aria-describedby={
                      invalidKeys.includes(key) ? `${key}-range` : undefined
                    }
                    onChange={(event) => {
                      if (numericPattern.test(event.target.value))
                        setDraftValue(key, event.target.value);
                    }}
                    className={cn(
                      "h-6 w-[60px] rounded-md border border-gray-border px-2 text-center text-xs",
                      invalidKeys.includes(key) &&
                        "border-primary outline-primary",
                    )}
                  />
                </div>
                <input
                  type="range"
                  min={min}
                  max={max}
                  step={step}
                  value={numericValue}
                  disabled={isPredicting}
                  onChange={(event) => setDraftValue(key, event.target.value)}
                  className="h-1 w-full cursor-pointer appearance-none rounded-full accent-[#6B7478] disabled:cursor-wait"
                  style={{
                    background: `linear-gradient(to right, #6B7478 0%, #6B7478 ${progress}%, #E5E7E8 ${progress}%, #E5E7E8 100%)`,
                  }}
                />
                {invalidKeys.includes(key) && (
                  <p id={`${key}-range`} className="text-xs text-primary">
                    Enter {spec.type === "int" ? "a whole number" : "a number"}{" "}
                    {Number.isFinite(limit)
                      ? `from ${min} to ${limit}`
                      : `of ${min} or more`}
                  </p>
                )}
              </div>
            );
          })}
        </div>

        <div className="flex flex-col gap-2">
          <h3 className="text-xs font-medium text-grey">Display</h3>
          <label className="flex items-center justify-between gap-3 text-xs text-dark">
            Show details on hover
            <span className="relative inline-flex h-4 w-8 items-center">
              <input
                type="checkbox"
                checked={showHoverDetails}
                onChange={(event) => setShowHoverDetails(event.target.checked)}
                className="peer sr-only"
              />
              <span className="h-4 w-8 rounded-full bg-grey transition-colors peer-checked:bg-[#DF4041]" />
              <span className="absolute left-0.5 size-3 rounded-full bg-white transition-transform peer-checked:translate-x-4" />
            </span>
          </label>
        </div>

        <div className="-mx-4 flex items-center justify-between border-t border-gray-border px-4 pt-3">
          {/* <div className="flex items-center gap-2">
            <button
              type="button"
              disabled
              className="flex  size-8 items-center justify-center rounded bg-off-white text-grey opacity-50"
            >
              <RedoIcon />
            </button>
            <button
              type="button"
              disabled
              className="flex size-8 items-center justify-center rounded bg-off-white text-grey opacity-50"
            >
              <UndoIcon />
            </button>
          </div> */}
          <button
            type="button"
            onClick={() => {
              setDraft({});
              onReset();
            }}
            disabled={
              isPredicting || (isParametersDefault && draftKeys.length === 0)
            }
            className="flex h-8 items-center gap-1.5 rounded-md bg-off-white px-2.5 text-xs text-dark enabled:hover:bg-gray-border disabled:cursor-not-allowed disabled:opacity-50 max-md:h-10 max-md:px-4"
          >
            <RefreshIcon />
            Reset
          </button>
          <button
            type="button"
            onClick={applyDraft}
            disabled={
              isPredicting || draftKeys.length === 0 || invalidKeys.length > 0
            }
            className="h-8 rounded-md bg-primary px-3 text-xs text-white enabled:hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50 max-md:h-10 max-md:px-4"
          >
            Apply
          </button>
        </div>
      </div>
    </aside>
  );
};

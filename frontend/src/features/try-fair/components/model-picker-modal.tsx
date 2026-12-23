import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useAuth } from "@/app/providers/auth-provider";
import { BaseModelStacItem } from "@/features/try-fair/api/stac";
import { useImageryCountry } from "@/features/try-fair/hooks/use-imagery-country";
import { Button } from "@/components/ui/button";
import {
  SwitchSampleDialog,
  shouldShowSwitchWarning,
} from "@/features/try-fair/components/model-picker/switch-sample-dialog";
import { GlobeSearchIcon } from "@/components/ui/icons/globe-search-icon";
import { ModelType } from "@/enums";
import { useStartMappingStore } from "@/features/try-fair/utils/start-mapping-store";
import { ImagerySource } from "@/features/try-fair/components/imagery/imagery-location-modal";
import type { ImagerySelection } from "@/features/try-fair/types/imagery-types";
import { useTryFairParams } from "@/features/try-fair/hooks/use-try-fair-params";
import {
  useGetAPIBaseModelById,
  useGetAPILocalModelById,
  useGetFeaturesToMap,
  usePinnedModelStats,
} from "@/features/try-fair/api/features-to-map";
import { ModelDetailsDialog } from "@/features/try-fair/components/model-picker/model-details-dialog";
import { cn, showErrorToast } from "@/utils";
import { ChooseImageryIcon } from "@/components/ui/icons/choose-imagery-icon";
import { DoubleArrowIcon } from "@/components/ui/icons/double-arrow-icon";
import { ChevronDownIcon } from "@/components/ui/icons";
import { LocationSearchIcon } from "@/components/ui/icons/location-search-icon";
import {
  FeatureDropdown,
  FeatureListItem,
} from "@/features/try-fair/components/model-picker/feature-to-map-list";
import useScreenSize from "@/hooks/use-screen-size";
import {
  RadioDot,
  FeatureBadge,
  ExperimentalModelBadge,
  SelectedModelBadge,
} from "@/features/try-fair/components/model-picker/model-picker-badges";
import { ImageryPreviewCard } from "@/features/try-fair/components/model-picker/imagery-preview-card";
import { RecentImageriesList } from "@/features/try-fair/components/model-picker/recent-imageries-list";
import { StartTourButton } from "@/features/try-fair/components/start-mapping-tour";
import { tourStepId, useTourStore } from "@/features/try-fair/utils/tour-store";
import type { RecentImageryEntry } from "@/features/try-fair/hooks/use-recent-imageries";
import { featureDisplayName } from "@/features/try-fair/utils/common";
import {
  formatRuns,
  mapRequestTotal,
  getProducers,
} from "@/features/try-fair/components/model-picker/model-usage";

// ─── ModelPicker trigger ──────────────────────────────────────────────────────

type ModelPickerProps = {
  selectedModel: BaseModelStacItem | null;
  onSelect: (model: BaseModelStacItem) => void;
  models: BaseModelStacItem[];
  loading?: boolean;
  disabled?: boolean;
  /** No sample models exist, so there's nothing to select. */
  noSamples?: boolean;
  /** Opens the page-level modal dialog (desktop + mobile). */
  openMobileDialog?: () => void;
};

export const ModelPicker: React.FC<ModelPickerProps> = ({
  selectedModel,
  loading = false,
  disabled = false,
  noSamples = false,
  openMobileDialog,
}) => {
  // const place = selectedModel?.properties["fair:preview"]?.place;
  // const selectedLocation = [place?.name, place?.country]
  //   .filter(Boolean)
  //   .join(", ");
  const { feature } = useTryFairParams();
  const { currentModelType, selectedImagery } = useStartMappingStore();

  const isImagerySelected =
    currentModelType === ModelType.IMAGERY && !!selectedImagery;
  const selectedImageryName =
    selectedImagery?.source === ImagerySource.OPEN_AERIAL_MAP
      ? selectedImagery.item.title
      : "Custom Imagery";
  const triggerContent = (
    <div className="flex items-center justify-between gap-2 w-full">
      <LocationSearchIcon className="size-5 shrink-0" />
      <div className="w-full text-left flex-1 min-w-0">
        {isImagerySelected ? (
          <>
            <p
              className="font-semibold text-dark text-xs leading-tight capitalize truncate"
              title={selectedImageryName}
            >
              {selectedImageryName}
            </p>
            <p className="text-grey font-semibold text-[10px] leading-tight truncate">
              {featureDisplayName(feature)}
            </p>
          </>
        ) : loading ? (
          <p className="text-grey text-xs animate-pulse">Loading models…</p>
        ) : selectedModel ? (
          <>
            <p
              className="font-semibold text-dark text-xs leading-tight truncate"
              title={selectedModel.properties.title}
            >
              {selectedModel.properties.title}
            </p>
            <div className="flex flex-wrap items-center gap-1">
              <p className="text-grey font-semibold text-[10px] leading-tight truncate">
                {featureDisplayName(
                  selectedModel.properties["fair:category"] ?? feature,
                )}
              </p>
              <ExperimentalModelBadge
                category={selectedModel.properties["fair:category"] ?? feature}
              />
            </div>
          </>
        ) : (
          <p className="text-grey text-xs">
            {noSamples ? "Samples are unavailable" : "Select a model"}
          </p>
        )}
      </div>
      <ChevronDownIcon className="size-3 shrink-0" />
    </div>
  );

  // Both viewports now open the page-level modal dialog.
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={openMobileDialog}
      className="w-full h-full flex items-center text-left cursor-pointer"
    >
      {triggerContent}
    </button>
  );
};

// ─── Sentinel key for imagery selection ──────────────────────────────────────

const IMAGERY_KEY = "imagery";

// ─── Tab constants ────────────────────────────────────────────────────────────

export const TAB_SAMPLES = "Try samples";
export const TAB_CHOOSE = "Setup";

export const ModelPickerContent = ({
  selectedModel,
  onSelect,
  models,
  onClose,
  feature,
  onFeatureChange,
  onChooseImagery,
  stagedImagery,
  onApplyStagedImagery,
  recentImageries = [],
  onApplyRecentImagery,
  onClearRecentImageries,
  hasProgress = true,
}: {
  selectedModel: BaseModelStacItem | null;
  onSelect: (model: BaseModelStacItem) => void;
  models: BaseModelStacItem[];
  onClose?: () => void;
  feature?: string;
  onFeatureChange?: (slug: string) => void;
  onChooseImagery?: () => void;
  stagedImagery?: ImagerySelection | null;
  onApplyStagedImagery?: (selection: ImagerySelection) => void;
  recentImageries?: RecentImageryEntry[];
  onApplyRecentImagery?: (entry: RecentImageryEntry) => void;
  onClearRecentImageries: () => void;
  /** Whether a switch would clear predictions; only then is it confirmed. */
  hasProgress?: boolean;
}) => {
  const { setChooseLocation, mode, mappingMode } = useTryFairParams();
  const { isAuthenticated } = useAuth();
  // Advanced mode needs a signed-in user, as in the sidebar.
  const isAdvancedMode = isAuthenticated && mappingMode === "advanced";
  // Samples are pinned base or local models; the details dialog needs their API row.
  const [detailsSample, setDetailsSample] = useState<BaseModelStacItem | null>(
    null,
  );
  const detailsId = detailsSample?.id ?? null;
  const baseLookup = useGetAPIBaseModelById(detailsId, isAdvancedMode);
  const localLookup = useGetAPILocalModelById(detailsId, isAdvancedMode);
  const baseDetails = baseLookup.data?.results[0];
  const detailsModel = baseDetails ?? localLookup.data?.results[0] ?? null;
  const detailsSettled = !baseLookup.isPending && !localLookup.isPending;
  const { data: pinnedStats } = usePinnedModelStats();
  const samples = [...models].sort((first, second) => {
    const a = pinnedStats?.get(first.id);
    const b = pinnedStats?.get(second.id);
    return (
      mapRequestTotal(b ?? {}) - mapRequestTotal(a ?? {}) ||
      (b?.star_count ?? 0) - (a?.star_count ?? 0) ||
      (b?.created_at ?? "").localeCompare(a?.created_at ?? "")
    );
  });
  useEffect(() => {
    if (!detailsSample || detailsModel || !detailsSettled) return;
    const error = baseLookup.error ?? localLookup.error;
    showErrorToast(
      error ?? undefined,
      error
        ? "Unable to load the model details. Please try again."
        : "Details are not available for this model.",
    );
    setDetailsSample(null);
  }, [
    detailsSample,
    detailsModel,
    detailsSettled,
    baseLookup.error,
    localLookup.error,
  ]);
  const { currentModelType, selectedImagery } = useStartMappingStore();
  const { isSmallViewport } = useScreenSize();

  const isImageryModeActive =
    currentModelType === ModelType.IMAGERY || mode === ModelType.IMAGERY;

  // Keep the navigation stable; only the initially selected tab reflects the
  // current selection. Samples use demo imagery, while a user-selected
  // imagery source opens the custom-setup tab.
  const tabs = [TAB_SAMPLES, TAB_CHOOSE];

  // Active tab: defaults to whichever mode is currently active
  const [activeTab, setActiveTab] = useState<string>(() =>
    isImageryModeActive ? TAB_CHOOSE : TAB_SAMPLES,
  );

  // Imagery panel sub-view: "preview" shows the map card, "recent" shows the list.
  const [imageryPanelView, setImageryPanelView] = useState<
    "preview" | "recent"
  >("preview");

  // Choice staged in the picker but not yet applied (committed only on Apply).
  const [stagedRecentImagery, setStagedRecentImagery] =
    useState<RecentImageryEntry | null>(null);
  const [pendingSwitch, setPendingSwitch] = useState<
    BaseModelStacItem | "custom" | null
  >(null);

  // Feature staged in the picker but not yet applied (committed only on Apply).
  const [stagedFeatureSlug, setStagedFeatureSlug] = useState<string | null>(
    null,
  );

  // Drop staged choice and sync tab when committed selection changes.
  useEffect(() => {
    setStagedRecentImagery(null);
    setStagedFeatureSlug(null);
    setActiveTab(
      currentModelType === ModelType.IMAGERY || mode === ModelType.IMAGERY
        ? TAB_CHOOSE
        : TAB_SAMPLES,
    );
  }, [selectedModel, currentModelType, mode]);

  // A new browser selection supersedes any unapplied recent-list choice.
  useEffect(() => {
    if (!stagedImagery) return;
    setStagedRecentImagery(null);
    setImageryPanelView("preview");
    setActiveTab(TAB_CHOOSE);
  }, [stagedImagery]);

  // Imagery currently shown (staged selection, else the applied imagery).
  const activeImagerySelection =
    stagedRecentImagery?.selection ?? stagedImagery ?? selectedImagery;

  // Imagery metadata
  const imageryCountry = useImageryCountry(
    activeImagerySelection?.bounds ?? null,
  );
  const isOpenAerialMapImagery =
    activeImagerySelection?.source === ImagerySource.OPEN_AERIAL_MAP;
  let activeImageryTitle = "";
  if (isOpenAerialMapImagery) {
    activeImageryTitle = activeImagerySelection.item.title;
  } else if (activeImagerySelection) {
    activeImageryTitle = imageryCountry?.place ?? "Custom Imagery";
  }
  const activeImagerySourceLabel = isOpenAerialMapImagery
    ? "OpenAerialMap"
    : "Custom";

  // Feature list from API
  const { data: featuresResponse } = useGetFeaturesToMap();
  const featureOptions = (featuresResponse?.results ?? []).filter(
    (featureOption) => featureOption.slug !== "other",
  );
  const activeFeatureSlug = stagedFeatureSlug ?? feature;
  const activeFeature =
    featureOptions.find(
      (featureOption) => featureOption.slug === activeFeatureSlug,
    ) ??
    featureOptions[0] ??
    null;

  const appliedSelectionKey =
    currentModelType === ModelType.IMAGERY
      ? (selectedImagery?.tileUrl ?? IMAGERY_KEY)
      : (selectedModel?.id ?? null);
  const stagedImageryKey =
    stagedRecentImagery?.tileUrl ?? stagedImagery?.tileUrl ?? null;
  const hasStagedFeatureChange =
    stagedFeatureSlug !== null && stagedFeatureSlug !== feature;
  const hasUnappliedChanges =
    (stagedImageryKey !== null && stagedImageryKey !== appliedSelectionKey) ||
    hasStagedFeatureChange;

  const applyCustomSetup = () => {
    const tour = useTourStore.getState();
    if (tourStepId(tour.path, tour.step) === "apply") tour.next();
    setPendingSwitch(null);
    if (stagedRecentImagery) {
      onApplyRecentImagery?.(stagedRecentImagery);
    } else if (stagedImagery) {
      onApplyStagedImagery?.(stagedImagery);
    }
    if (hasStagedFeatureChange && stagedFeatureSlug) {
      onFeatureChange?.(stagedFeatureSlug);
    }
    setStagedRecentImagery(null);
    setStagedFeatureSlug(null);
    onClose?.();
  };

  const handleChooseOwnImagery = () => {
    if (onChooseImagery) {
      onChooseImagery();
    } else {
      setChooseLocation(true);
    }
    onClose?.();
  };

  const applySample = (model: BaseModelStacItem) => {
    setPendingSwitch(null);
    setStagedRecentImagery(null);
    setStagedFeatureSlug(null);
    onSelect(model);
    onClose?.();
  };

  const handleApply = () => {
    if (!hasUnappliedChanges) return;
    if (
      hasProgress &&
      (selectedModel !== null || isImageryModeActive) &&
      shouldShowSwitchWarning()
    ) {
      setPendingSwitch("custom");
    } else {
      applyCustomSetup();
    }
  };

  const handleSelectSample = (model: BaseModelStacItem) => {
    if (!isImageryModeActive && selectedModel?.id === model.id) {
      onClose?.();
      return;
    }
    if (
      hasProgress &&
      (selectedModel !== null || isImageryModeActive) &&
      shouldShowSwitchWarning()
    ) {
      setPendingSwitch(model);
    } else {
      applySample(model);
    }
  };

  return (
    <div className="flex  flex-col">
      {/* Portalled so it isn't trapped in the picker dialog or the phone sheet. */}
      {detailsSample &&
        detailsModel &&
        createPortal(
          <ModelDetailsDialog
            model={detailsModel}
            source={baseDetails ? "base" : "local"}
            isSelected={appliedSelectionKey === detailsSample.id}
            onClose={() => setDetailsSample(null)}
            onUseModel={() => {
              setDetailsSample(null);
              handleSelectSample(detailsSample);
            }}
          />,
          document.body,
        )}
      {pendingSwitch && (
        <SwitchSampleDialog
          selectionType={pendingSwitch === "custom" ? "imagery" : "sample"}
          onCancel={() => setPendingSwitch(null)}
          onConfirm={() => {
            if (pendingSwitch === "custom") {
              applyCustomSetup();
            } else {
              applySample(pendingSwitch);
            }
          }}
        />
      )}
      {/* ── Tabs header + Apply ── */}
      <div className="flex h-14 shrink-0 items-end border-b border-gray-border mb-4">
        <div className="flex flex-1">
          {tabs.map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setActiveTab(tab)}
              className={cn(
                "flex-1 px-4 pb-3 text-sm font-medium transition-colors border-b-2 -mb-px sm:flex-none",
                activeTab === tab
                  ? "border-primary text-dark"
                  : "border-transparent text-grey hover:text-dark",
              )}
            >
              {tab}
            </button>
          ))}
          <span
            className={cn(
              "ml-auto flex items-center pb-3 pl-3",
              activeTab === TAB_CHOOSE && !isSmallViewport && "pr-3",
            )}
          >
            <StartTourButton
              path={
                activeTab === TAB_CHOOSE
                  ? "setup"
                  : isAdvancedMode
                    ? "advanced"
                    : "samples"
              }
            />
          </span>
        </div>
        {activeTab === TAB_CHOOSE && !isSmallViewport && (
          <div className="pb-3" data-tour="setup-apply">
            <Button
              type="button"
              size="medium"
              className="!w-fit"
              rounded
              fontSize="12px"
              disabled={!hasUnappliedChanges}
              onClick={handleApply}
            >
              Apply
            </Button>
          </div>
        )}
      </div>

      {/* ── Samples tab ── */}
      {activeTab === TAB_SAMPLES && (
        <div className="space-y-4 h-[520px]">
          {/* Banner: navigate to choose-your-own */}
          <button
            type="button"
            onClick={() => setActiveTab(TAB_CHOOSE)}
            className="w-full flex items-center justify-between gap-3 bg-dark text-white rounded-lg px-4 py-3 text-left"
          >
            <div className="flex items-center gap-3">
              <GlobeSearchIcon className="text-white shrink-0" />
              <p className="text-sm">
                Choose your own <strong>feature</strong> and{" "}
                <strong>location</strong> to map
              </p>
            </div>
            <DoubleArrowIcon />
          </button>

          {/* Model cards grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {samples.length > 0 ? (
              samples.map((model, index) => {
                const isApplied = appliedSelectionKey === model.id;
                const producers = getProducers(model.properties)
                  .map((producer) => producer.name)
                  .join(", ");
                const stats = isAdvancedMode && pinnedStats?.get(model.id);
                return (
                  // "Details" is a sibling, since a button can't contain another button.
                  <div key={model.id} className="relative">
                    <button
                      type="button"
                      data-tour={index === 0 ? "sample" : undefined}
                      onClick={() => handleSelectSample(model)}
                      className={cn(
                        "flex h-full w-full flex-col text-left p-3 bg-frosted-blue rounded-lg transition-colors",
                        isApplied ? "border-primary border-2" : "",
                      )}
                    >
                      <div className="flex items-start justify-between gap-2 mb-1">
                        <p className="text-dark text-sm font-bold leading-tight flex-1 min-w-0 break-words">
                          {model?.properties?.title ?? ""}
                        </p>
                        {isApplied ? (
                          <SelectedModelBadge selected={isApplied} />
                        ) : (
                          <RadioDot darkBorder={true} selected={false} />
                        )}
                      </div>
                      {(producers || stats) && (
                        <p
                          className={cn(
                            "text-grey text-xs mb-2",
                            isAdvancedMode && "mb-3",
                          )}
                        >
                          {[
                            producers && `By: ${producers}`,
                            stats && formatRuns(stats),
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </p>
                      )}
                      <div
                        className={cn(
                          "mt-auto flex flex-wrap items-center gap-2",
                          isAdvancedMode && "pr-20",
                        )}
                      >
                        <FeatureBadge
                          label={
                            model.properties["fair:category"] ??
                            model.properties.keywords[0] ??
                            ""
                          }
                        />
                        <ExperimentalModelBadge
                          category={model.properties["fair:category"]}
                        />
                      </div>
                    </button>
                    {isAdvancedMode && (
                      <button
                        type="button"
                        onClick={() => setDetailsSample(model)}
                        disabled={
                          detailsSample?.id === model.id && !detailsModel
                        }
                        aria-label={`View details of ${model.properties.title}`}
                        className="absolute bottom-2 right-3 rounded-lg border border-gray-border bg-white px-4 py-1.5 text-xs font-medium leading-4 text-dark focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-wait"
                      >
                        Details
                      </button>
                    )}
                  </div>
                );
              })
            ) : (
              <div className="col-span-2 flex flex-col items-center justify-center gap-3 py-10 px-4 text-center">
                <div>
                  <p className="text-dark font-semibold text-sm mb-1">
                    Samples are unavailable
                  </p>
                  <p className="text-grey text-xs max-w-xs">
                    There are no sample models to map with right now.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab(TAB_CHOOSE)}
                  className="text-xs font-medium text-primary underline"
                >
                  Set up your own
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ── Custom setup tab ── */}
      {activeTab === TAB_CHOOSE && (
        // Phones: feature dropdown above the imagery, Apply at the bottom.
        // Wider screens: feature list beside the imagery.
        <div className="flex flex-col gap-4 sm:h-[520px] sm:flex-row">
          <div
            data-tour="setup-feature"
            className="flex shrink-0 flex-col overflow-hidden sm:w-[180px]"
          >
            <p className="text-xs pb-2">Feature to map</p>
            {isSmallViewport ? (
              <FeatureDropdown
                features={featureOptions}
                selectedSlug={activeFeature?.slug ?? activeFeatureSlug ?? ""}
                selectedLabel={activeFeature?.label ?? "Select a feature"}
                onSelect={setStagedFeatureSlug}
              />
            ) : (
              <div className="flex flex-col bg-frosted-blue border  rounded-lg flex-1 px-1  overflow-y-auto">
                {featureOptions.map((featureOption) => (
                  <FeatureListItem
                    key={featureOption.slug}
                    feature={featureOption}
                    isSelected={activeFeatureSlug === featureOption.slug}
                    disabled={false}
                    onSelect={setStagedFeatureSlug}
                  />
                ))}
              </div>
            )}
          </div>

          {/* Right: Imagery panel */}
          {/* Phones: a fixed-height block (flex-1 would collapse it to 0 in
              this content-sized column), sized to the screen so Apply below
              shows without scrolling (the sheet is at most 92dvh; ~370px goes
              to its header, tabs, feature dropdown and Apply). Wider screens:
              fill the row. */}
          <div
            data-tour="setup-imagery"
            className="flex h-[clamp(200px,calc(92dvh-370px),420px)] flex-none flex-col overflow-hidden sm:h-auto sm:flex-1"
          >
            {imageryPanelView === "recent" ? (
              /* Recent imageries list sub-view */
              <RecentImageriesList
                recentImageries={recentImageries}
                currentTileUrl={activeImagerySelection?.tileUrl ?? null}
                onSelectRecent={(entry) => {
                  setStagedRecentImagery(entry);
                  // Phones stay on the list (the check shows the choice)
                  // and confirm with Apply below it.
                  if (!isSmallViewport) setImageryPanelView("preview");
                }}
                onBack={() => setImageryPanelView("preview")}
                onClear={onClearRecentImageries}
              />
            ) : activeImagerySelection ? (
              /* Imagery preview with map — default sub-view */
              <>
                <div className="flex items-center justify-between  pb-2">
                  <p className="text-sm  text-dark">Imagery</p>
                  <button
                    type="button"
                    onClick={() => setImageryPanelView("recent")}
                    className="text-primary flex items-center gap-1 text-xs font-medium"
                  >
                    Recent <ChevronDownIcon className="size-3 -rotate-90" />
                  </button>
                </div>
                <div className="flex-1 overflow-y-auto px-2 pb-2 space-y-2">
                  <ImageryPreviewCard
                    selectedImagery={activeImagerySelection}
                    imageryTitle={activeImageryTitle}
                    imagerySourceLabel={activeImagerySourceLabel}
                    imageryCountry={imageryCountry}
                    onChangeImagery={handleChooseOwnImagery}
                  />
                </div>
              </>
            ) : (
              /* Empty state — centered */
              <div className="flex h-full flex-col">
                <div className="flex items-center justify-between pb-2">
                  <p className="text-sm text-dark">Imagery</p>
                  {recentImageries.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setImageryPanelView("recent")}
                      className="text-primary flex items-center gap-1 text-xs font-medium"
                    >
                      Recent <ChevronDownIcon className="size-3 -rotate-90" />
                    </button>
                  )}
                </div>

                <div className="flex-1 min-h-0 sm:min-h-[360px] flex border border-gray-border rounded-lg flex-col items-center justify-center p-4 text-center gap-3 sm:p-6 sm:gap-4">
                  <div>
                    <ChooseImageryIcon />
                  </div>
                  <p className="text-grey max-w-lg text-xs">
                    Choose imagery to map{" "}
                    <span>{activeFeature?.label ?? "buildings"}</span>
                  </p>
                  <Button
                    type="button"
                    size="medium"
                    className="!w-fit"
                    fontSize="12px"
                    rounded
                    onClick={handleChooseOwnImagery}
                  >
                    Choose Imagery
                  </Button>
                </div>
              </div>
            )}
          </div>

          {isSmallViewport && (
            <button
              type="button"
              data-tour="setup-apply"
              disabled={!hasUnappliedChanges}
              onClick={handleApply}
              className="w-full rounded-lg bg-primary py-3 text-sm text-white disabled:cursor-not-allowed disabled:bg-[#E3E5E8]"
            >
              Apply
            </button>
          )}
        </div>
      )}
    </div>
  );
};

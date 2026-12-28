import { createPortal } from "react-dom";
import { useState, useMemo, useEffect, useRef } from "react";
import {
  useGetAllAPIBaseModels,
  useGetAllAPILocalModels,
  useGetFeaturesToMap,
} from "@/features/try-fair/api/features-to-map";
import {
  RadioDot,
  ArchivedModelBadge,
  ExperimentalModelBadge,
  PrivateModelBadge,
} from "@/features/try-fair/components/model-picker/model-picker-badges";
import useScreenSize from "@/hooks/use-screen-size";
import { useAuth } from "@/app/providers/auth-provider";
import {
  ChoiceMenu,
  OWNER_LABELS,
  SORT_LABELS,
  VISIBILITY_LABELS,
} from "@/components/shared/filters/choice-menu";
import { SearchIcon } from "@/components/ui/icons/search-icon";
import { ChevronDownIcon } from "@/components/ui/icons";
import { ToolTip } from "@/components/ui/tooltip";
import { ToolTipPlacement } from "@/enums";
import type { BaseModelStacItem } from "@/features/try-fair/api/stac";
import { StarredIcon } from "@/components/ui/icons/starred-icon";
import { useTryFairParams } from "@/features/try-fair/hooks/use-try-fair-params";
import {
  FeatureDropdown,
  FeatureListItem,
} from "@/features/try-fair/components/model-picker/feature-to-map-list";
import { APIBaseModelItem } from "@/features/try-fair/types/data-types";
import { ModelDetailsDialog } from "@/features/try-fair/components/model-picker/model-details-dialog";
import { InfoTip } from "@/features/try-fair/components/info-tip";
import type { EvaluationArea } from "@/features/try-fair/components/model-picker/model-card-extras";
import {
  formatMadeBy,
  formatRuns,
} from "@/features/try-fair/components/model-picker/model-usage";

type ModelSource = "base" | "local";

const MODEL_SOURCE_LABELS: Record<ModelSource, string> = {
  base: "Base models",
  local: "Local models",
};

const ITEMS_PER_PAGE = 9;

type AdvancedModelPickerProps = {
  selectedModel: BaseModelStacItem | null;
  loading?: boolean;
  disabled?: boolean;
  openDialog?: () => void;
};

export const AdvancedModelPicker: React.FC<AdvancedModelPickerProps> = ({
  selectedModel,
  loading = false,
  disabled = false,
  openDialog,
}) => {
  return (
    <div>
      <p className="text-dark text-xs mb-2">Model</p>
      <button
        type="button"
        onClick={openDialog}
        disabled={disabled}
        className="w-full flex items-center justify-between bg-gray-white border border-gray-border rounded-lg px-3 py-2.5 transition-colors hover:border-grey disabled:cursor-wait"
      >
        <span className="flex min-w-0 flex-1 flex-col items-start gap-1 text-left">
          <span className="max-w-full text-dark text-sm font-medium truncate">
            {loading ? (
              <span className="text-grey text-xs animate-pulse">
                Loading models…
              </span>
            ) : (
              (selectedModel?.properties.title ?? "Select a model")
            )}
          </span>
        </span>
        <ChevronDownIcon className="size-4 text-grey shrink-0" />
      </button>
    </div>
  );
};

type AdvancedModelPickerContentProps = {
  feature: string;
  onSelect: (model: BaseModelStacItem) => void;
  onFeatureChange?: (slug: string) => void;
  /** Closes the picker once a model has been applied. */
  onClose?: () => void;
  onGoToArea?: (area: EvaluationArea) => void;
  /** Opens a model on its sample area, with the sample imagery. */
  onViewSample?: (model: BaseModelStacItem) => void;
};

/**
 * Changing the feature is held here as temporary state and never picks a
 * model: the new feature's list starts unselected and nothing on the page
 * changes until the user clicks a model. Clicking a model applies it (with
 * the feature) and closes the picker. Closing without clicking one keeps the
 * model selected before the picker opened; the picker is unmounted when
 * closed, so every opening starts fresh.
 */
export const AdvancedModelPickerContent = ({
  feature,
  onSelect,
  onFeatureChange,
  onClose,
  onGoToArea,
  onViewSample,
}: AdvancedModelPickerContentProps) => {
  const [source, setSource] = useState<ModelSource>("base");
  const [search, setSearch] = useState("");
  const [owner, setOwner] = useState<keyof typeof OWNER_LABELS>("all");
  const [visibility, setVisibility] =
    useState<keyof typeof VISIBILITY_LABELS>("all");
  const [sort, setSort] = useState<keyof typeof SORT_LABELS>("models");
  const { user } = useAuth();
  const [page, setPage] = useState(0);
  const { isSmallViewport } = useScreenSize();
  const { selectedModelId, modelId, setSelectedModelId } = useTryFairParams();
  const activeModelId = selectedModelId ?? modelId;
  // Model whose details dialog is open.
  const [detailsModel, setDetailsModel] = useState<APIBaseModelItem | null>(
    null,
  );

  // Feature list from API
  const { data: featuresData } = useGetFeaturesToMap();
  const featureList = (featuresData?.results ?? []).filter(
    (f) => f.slug !== "other",
  );
  const [stagedFeature, setStagedFeature] = useState<string | null>(null);

  const effectiveFeatureSlug = stagedFeature ?? feature;
  const isFeatureChanged = effectiveFeatureSlug !== feature;
  const featureLabel =
    featureList.find((item) => item.slug === effectiveFeatureSlug)?.label ??
    effectiveFeatureSlug.replace(/[-_]/g, " ");

  // Drop the staged feature when the committed feature changes externally.
  useEffect(() => {
    setStagedFeature(null);
  }, [feature]);

  // Fetch models for the effective (staged or committed) feature
  const { data: baseModelsData, isLoading: baseLoading } =
    useGetAllAPIBaseModels(effectiveFeatureSlug);
  const { data: localModelsData, isLoading: localLoading } =
    useGetAllAPILocalModels(effectiveFeatureSlug);

  const sourceChosen = useRef(false);
  useEffect(() => {
    if (sourceChosen.current || baseLoading || localLoading) return;
    sourceChosen.current = true;
    const isActive = (model: APIBaseModelItem) =>
      model.stac_item_id === activeModelId;
    if (
      localModelsData?.results.some(isActive) &&
      !baseModelsData?.results.some(isActive)
    ) {
      setSource("local");
    }
  }, [
    baseLoading,
    localLoading,
    baseModelsData,
    localModelsData,
    activeModelId,
  ]);

  const defaultModelId = featureList.find(
    (item) => item.slug === effectiveFeatureSlug,
  )?.default_model;
  const models = useMemo(() => {
    const listed =
      source === "base"
        ? (baseModelsData?.results ?? [])
        : (localModelsData?.results ?? []);
    const shown = listed.filter(
      (m) =>
        (owner !== "pinned" || m.is_pinned) &&
        (owner !== "mine" || m.user?.osm_id === user?.osm_id) &&
        (visibility === "all" || m.visibility === visibility),
    );
    // The API lists the most used first, so only the other sorts reorder.
    const sorted =
      sort === "stars"
        ? [...shown].sort((a, b) => b.star_count - a.star_count)
        : sort === "newest"
          ? [...shown].sort((a, b) => b.created_at.localeCompare(a.created_at))
          : shown;
    const raw = [
      ...sorted.filter((m) => m.stac_item_id === defaultModelId),
      ...sorted.filter((m) => m.stac_item_id !== defaultModelId),
    ];

    if (!search.trim()) return raw;
    const q = search.toLowerCase();
    return raw.filter(
      (m) => m.name.toLowerCase().includes(q) || String(m.id).includes(q),
    );
  }, [
    source,
    baseModelsData,
    localModelsData,
    search,
    defaultModelId,
    owner,
    visibility,
    sort,
    user?.osm_id,
  ]);

  // Reset page when source or search changes
  const totalPages = Math.max(1, Math.ceil(models.length / ITEMS_PER_PAGE));
  const safePage = Math.min(page, totalPages - 1);
  const toolbarRef = useRef<HTMLDivElement>(null);
  const goToPage = (next: number, fromBottom: boolean) => {
    setPage(Math.min(totalPages - 1, Math.max(0, next)));
    if (fromBottom) toolbarRef.current?.scrollIntoView({ block: "start" });
  };
  const renderPager = (fromBottom: boolean) => (
    <div className="flex items-center gap-2 text-sm text-grey shrink-0">
      <span>
        {startIdx}-{endIdx} of {models.length}
      </span>
      <button
        type="button"
        aria-label="Previous page"
        disabled={safePage === 0}
        onClick={() => goToPage(safePage - 1, fromBottom)}
        className="p-1 rounded hover:bg-light-gray disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
      >
        <ChevronDownIcon className="size-3 rotate-90" />
      </button>
      <button
        type="button"
        aria-label="Next page"
        disabled={safePage >= totalPages - 1}
        onClick={() => goToPage(safePage + 1, fromBottom)}
        className="p-1 rounded hover:bg-light-gray disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
      >
        <ChevronDownIcon className="size-3 -rotate-90" />
      </button>
    </div>
  );
  const pageModels = models.slice(
    safePage * ITEMS_PER_PAGE,
    (safePage + 1) * ITEMS_PER_PAGE,
  );

  const isLoading = source === "base" ? baseLoading : localLoading;

  const startIdx = models.length > 0 ? safePage * ITEMS_PER_PAGE + 1 : 0;
  const endIdx = Math.min((safePage + 1) * ITEMS_PER_PAGE, models.length);

  // The committed model is highlighted only while browsing its feature; a
  // newly chosen feature starts with no model selected.
  const highlightedModelId = isFeatureChanged ? null : activeModelId;

  const applyModel = (item: APIBaseModelItem) => {
    if (!item.stac) return;
    onSelect(item.stac);
    setSelectedModelId(item.stac_item_id);
    if (isFeatureChanged) onFeatureChange?.(effectiveFeatureSlug);
    onClose?.();
  };

  const handleSelectModel = (item: APIBaseModelItem) => {
    if (item.stac_item_id === activeModelId && !isFeatureChanged) return;
    applyModel(item);
  };

  const handleFeatureSelect = (slug: string) => {
    if (slug === effectiveFeatureSlug) return;
    setStagedFeature(slug === feature ? null : slug);
    setPage(0);
    setSearch("");
  };

  const featureListItems = featureList.map((f) => (
    <FeatureListItem
      key={f.slug}
      feature={f}
      includeUnpinned
      isSelected={effectiveFeatureSlug === f.slug}
      disabled={false}
      onSelect={handleFeatureSelect}
    />
  ));

  return (
    <div className="flex flex-col min-h-[428px]">
      {/* Portalled: on phones the picker sits in a sheet that moves with a
          transform, which would trap and clip this dialog inside it. */}
      {detailsModel &&
        createPortal(
          <ModelDetailsDialog
            model={detailsModel}
            source={source}
            isSelected={
              detailsModel !== null &&
              highlightedModelId === detailsModel.stac_item_id
            }
            onClose={() => setDetailsModel(null)}
            onUseModel={(model) => {
              setDetailsModel(null);
              handleSelectModel(model);
            }}
            onGoToArea={
              onGoToArea &&
              ((model, area) => {
                setDetailsModel(null);
                applyModel(model);
                onGoToArea(area);
              })
            }
            onViewSample={
              onViewSample &&
              ((model) => {
                if (!model.stac) return;
                setDetailsModel(null);
                onViewSample(model.stac);
                if (isFeatureChanged) onFeatureChange?.(effectiveFeatureSlug);
                onClose?.();
              })
            }
          />,
          document.body,
        )}
      {/* Phones: feature dropdown above a one-column model list. Wider
          screens: feature list beside a model grid. */}
      <div className="flex flex-1 flex-col gap-4 sm:flex-row">
        <div className="flex flex-col overflow-hidden sm:w-[180px] sm:shrink-0">
          <p className="text-xs pb-2">Feature to map</p>
          {isSmallViewport ? (
            <FeatureDropdown
              features={featureList}
              selectedSlug={effectiveFeatureSlug}
              selectedLabel={featureLabel}
              includeUnpinned
              onSelect={handleFeatureSelect}
            />
          ) : (
            <div className="flex flex-col bg-frosted-blue rounded-lg flex-1 px-1 overflow-y-auto">
              {featureListItems}
            </div>
          )}
        </div>
        <div className="flex-1 space-y-4">
          <div>
            <p className="flex items-center gap-1 pb-2 text-xs">
              Models
              <InfoTip
                label="base and local models"
                content="A base model does one task in many places. A local model is a base model trained further on labels from one area."
                placement={ToolTipPlacement.TOP}
              />
            </p>
            {/* Toolbar */}
            <div ref={toolbarRef} className="flex flex-wrap items-center gap-3">
              {/* Search */}
              <div className="flex min-h-11 w-full items-center gap-2 border border-gray-border rounded-lg px-3 bg-white flex-shrink-0 sm:w-auto">
                <SearchIcon className="size-4 text-grey" />
                <input
                  type="text"
                  placeholder="Search"
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setPage(0);
                  }}
                  className="bg-transparent outline-none text-sm text-dark placeholder:text-grey w-full sm:w-48"
                />
              </div>

              <ChoiceMenu
                name="Models"
                outlined
                labels={MODEL_SOURCE_LABELS}
                value={source}
                onChange={(next) => {
                  setSource(next);
                  setPage(0);
                }}
              />
              <ChoiceMenu
                name="Show"
                outlined
                labels={OWNER_LABELS}
                value={owner}
                onChange={(next) => {
                  setOwner(next);
                  setPage(0);
                }}
              />
              <ChoiceMenu
                name="Visibility"
                outlined
                labels={VISIBILITY_LABELS}
                value={visibility}
                onChange={(next) => {
                  setVisibility(next);
                  setPage(0);
                }}
              />
              <ChoiceMenu
                name="Sort"
                labels={SORT_LABELS}
                value={sort}
                onChange={(next) => {
                  setSort(next);
                  setPage(0);
                }}
              />

              {/* Spacer */}
              <div className="flex-1" />

              {renderPager(false)}
            </div>
          </div>
          {/* Model cards */}
          {isLoading ? (
            <div className="flex items-center justify-center py-12">
              <p className="text-grey text-sm animate-pulse">Loading models…</p>
            </div>
          ) : models.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-12 text-center">
              <p className="text-dark font-semibold text-sm mb-1">
                No models found
              </p>
              <p className="text-grey text-xs max-w-xs">
                {search
                  ? "Try a different search term."
                  : `No ${MODEL_SOURCE_LABELS[source].toLowerCase()} available for this feature.`}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {pageModels.map((model, index) => {
                const isSelected = highlightedModelId === model.stac_item_id;
                const madeBy = formatMadeBy(model);
                return (
                  // "Details" sits over the card's corner as a sibling:
                  // a button can't contain another button.
                  <div
                    key={model.id}
                    className="relative"
                    data-tour={index === 0 ? "sample" : undefined}
                  >
                    <button
                      type="button"
                      aria-pressed={isSelected}
                      onClick={() => handleSelectModel(model)}
                      className={`relative flex h-full w-full flex-col text-left p-3 bg-frosted-blue min-h-[98px] rounded-lg transition-colors ${
                        isSelected
                          ? "border-2 border-primary"
                          : "border-2 border-transparent"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2 mb-2">
                        <div className="min-w-0">
                          <p className="flex text-dark font-bold text-sm leading-tight">
                            <span className="truncate">
                              {model.stac.properties.title}
                            </span>
                            {model.stac_item_id === defaultModelId && (
                              <span
                                className="shrink-0 whitespace-pre text-primary"
                                title={`Default model for ${featureLabel.toLowerCase()}`}
                              >
                                {" *"}
                              </span>
                            )}
                          </p>
                          <p className="text-grey text-xs mt-0.5 break-words">
                            ID: {model.id} ·{" "}
                            <span className="whitespace-nowrap">
                              {formatRuns(model)}
                            </span>
                            {madeBy && <> · by {madeBy}</>}
                          </p>
                        </div>
                        <RadioDot selected={isSelected} />
                      </div>
                      <div>
                        <ExperimentalModelBadge
                          category={model.stac.properties["fair:category"]}
                        />
                      </div>
                      {/* Right side left free for "Details". */}
                      <div className="mt-auto flex flex-wrap items-center gap-x-2 gap-y-1 pt-3 pr-20">
                        <div className="flex items-center gap-1 text-grey text-xs">
                          <StarredIcon />
                          <span>({model.star_count})</span>
                        </div>
                        {model.is_pinned && (
                          <ToolTip
                            content={`This is a recommended model for mapping ${featureLabel.toLowerCase()}.`}
                            placement={
                              isSmallViewport
                                ? ToolTipPlacement.BOTTOM
                                : ToolTipPlacement.TOP
                            }
                          >
                            <span className="inline-flex items-center rounded border border-primary bg-secondary px-2 py-0.5 text-[10px] font-semibold leading-tight text-primary">
                              Pinned
                            </span>
                          </ToolTip>
                        )}
                        <PrivateModelBadge
                          visibility={model.visibility}
                          className="text-[10px]"
                        />
                        <ArchivedModelBadge
                          status={model.status}
                          className="text-[10px]"
                        />
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => setDetailsModel(model)}
                      aria-label={`View details of ${model.stac.properties.title}`}
                      className="absolute bottom-2 right-3 rounded-lg border border-gray-border bg-white px-4 py-1.5 text-xs font-medium leading-4 text-dark focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                    >
                      Details
                    </button>
                  </div>
                );
              })}
            </div>
          )}
          {isSmallViewport && (
            <div className="flex justify-end pb-16">
              {totalPages > 1 && renderPager(true)}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

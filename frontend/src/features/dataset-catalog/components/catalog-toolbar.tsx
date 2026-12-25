import { type KeyboardEvent, type RefObject, useRef, useState } from "react";
import { DropDown } from "@/components/ui/dropdown";
import {
  ChevronDownIcon,
  LayerStackIcon,
  SearchIcon,
} from "@/components/ui/icons";
import { FeatureCheckIcon } from "@/components/ui/icons/feature-check-icon";
import { DropdownPlacement } from "@/enums";
import type {
  CatalogOwner,
  CatalogSort,
} from "@/features/dataset-catalog/api/catalog";
import { Switch } from "@/components/ui/form";
import type { CatalogKind, MapPoints } from "@/features/dataset-catalog/types";
import { kindNoun } from "@/features/dataset-catalog/utils/entries";
import { featureCounts } from "@/features/dataset-catalog/utils/feature-counts";
import { getFeatureIcon } from "@/features/try-fair/components/model-picker/model-picker-badges";
import { featureDisplayName } from "@/features/try-fair/utils/common";
import { useDropdownMenu } from "@/hooks/use-dropdown-menu";
import { cn } from "@/utils";

const focusOnEscape =
  (trigger: RefObject<HTMLButtonElement | null>) => (event: KeyboardEvent) => {
    if (event.key === "Escape") trigger.current?.focus();
  };

const FeatureLabel = ({
  slug,
  count,
  kind,
}: {
  slug: string | null;
  count: number;
  kind: CatalogKind;
}) => {
  const Icon = slug ? getFeatureIcon(slug) : LayerStackIcon;
  return (
    <span className="flex min-w-0 items-center gap-2 text-xs text-dark">
      <Icon aria-hidden className="size-4 shrink-0" />
      <span className="truncate">
        {slug ? featureDisplayName(slug) : `All ${kindNoun(kind, 2)}`}
      </span>
      <span className="text-grey">{count}</span>
    </span>
  );
};

const FeatureFilter = ({
  kind,
  points,
  value,
  onChange,
}: {
  kind: CatalogKind;
  points: MapPoints | undefined;
  value: string | null;
  onChange: (slug: string | null) => void;
}) => {
  const { onDropdownHide, dropdownRef } = useDropdownMenu();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [isOpen, setIsOpen] = useState(false);
  const counts = featureCounts(points);
  const total = points?.features.length ?? 0;
  const options: [string | null, number][] = [[null, total], ...counts];
  const selectedCount = options.find(([slug]) => slug === value)?.[1] ?? 0;

  return (
    <div className="flex w-full flex-col gap-2 md:w-[280px]">
      <p className="text-xs text-dark">Feature</p>
      <DropDown
        ref={dropdownRef}
        sync="width"
        distance={6}
        className="w-full"
        disableCheveronIcon
        onDropdownShow={() => setIsOpen(true)}
        onDropdownHide={() => {
          setIsOpen(false);
          onDropdownHide();
        }}
        triggerComponent={
          <button
            ref={triggerRef}
            type="button"
            aria-label={`Feature: ${value ? featureDisplayName(value) : `All ${kindNoun(kind, 2)}`}, ${selectedCount}`}
            className="flex h-11 w-full items-center justify-between gap-2 rounded-md border border-gray-border bg-gray-white px-3"
          >
            <FeatureLabel slug={value} count={selectedCount} kind={kind} />
            <ChevronDownIcon
              aria-hidden
              className={cn(
                "size-3 shrink-0 text-grey transition-transform",
                isOpen && "rotate-180",
              )}
            />
          </button>
        }
      >
        <div
          onKeyDown={focusOnEscape(triggerRef)}
          className="flex max-h-[380px] w-full flex-col gap-2 overflow-y-auto rounded-md border border-gray-border bg-white p-2"
        >
          {options.map(([slug, count]) => (
            <button
              key={slug ?? "all"}
              type="button"
              aria-pressed={slug === value}
              onClick={() => {
                onChange(slug);
                onDropdownHide();
              }}
              className="flex min-h-11 shrink-0 items-center justify-between gap-2 rounded-lg bg-gray-white px-2 text-left font-medium hover:bg-gray-100"
            >
              <FeatureLabel slug={slug} count={count} kind={kind} />
              {slug === value && <FeatureCheckIcon className="size-4" />}
            </button>
          ))}
        </div>
      </DropDown>
    </div>
  );
};

const SORT_LABELS: Record<CatalogSort, string> = {
  stars: "Most stars",
  newest: "Newest",
  models: "Most models",
};

const OWNER_LABELS: Record<CatalogOwner, string> = {
  all: "All",
  pinned: "Pinned",
  mine: "Mine",
  public: "Public",
  private: "Private",
};

const VISITOR_LABELS = { all: OWNER_LABELS.all, pinned: OWNER_LABELS.pinned };

const ChoiceMenu = <TKey extends string>({
  name,
  labels,
  value,
  onChange,
}: {
  name: string;
  labels: Partial<Record<TKey, string>>;
  value: TKey;
  onChange: (key: TKey) => void;
}) => {
  const { onDropdownHide, dropdownRef } = useDropdownMenu();
  const triggerRef = useRef<HTMLButtonElement>(null);
  return (
    <DropDown
      ref={dropdownRef}
      placement={DropdownPlacement.BOTTOM_START}
      distance={4}
      disableCheveronIcon
      triggerComponent={
        <button
          ref={triggerRef}
          type="button"
          aria-label={`${name}: ${labels[value]}`}
          className="flex min-h-11 items-center gap-2 px-1 text-sm text-dark"
        >
          {labels[value]}
          <ChevronDownIcon aria-hidden className="size-3" />
        </button>
      }
    >
      <div
        onKeyDown={focusOnEscape(triggerRef)}
        className="w-44 rounded-lg border border-gray-border bg-white p-1"
      >
        {(Object.keys(labels) as TKey[])
          .filter((key) => labels[key])
          .map((key) => (
            <button
              key={key}
              type="button"
              aria-pressed={key === value}
              onClick={() => {
                onChange(key);
                onDropdownHide();
              }}
              className={cn(
                "flex min-h-11 w-full items-center rounded-md px-3 text-left text-sm hover:bg-off-white",
                key === value ? "font-medium text-primary" : "text-dark",
              )}
            >
              {labels[key]}
            </button>
          ))}
      </div>
    </DropDown>
  );
};

type CatalogToolbarProps = {
  kind: CatalogKind;
  points: MapPoints | undefined;
  count: number | undefined;
  feature: string | null;
  search: string;
  sort: CatalogSort;
  owner: CatalogOwner;
  showMap: boolean;
  isAuthenticated: boolean;
  onChange: (
    change: Partial<{
      feature: string | null;
      search: string;
      sort: CatalogSort;
      owner: CatalogOwner;
      map: boolean;
    }>,
  ) => void;
};

export const CatalogToolbar = ({
  kind,
  points,
  count,
  feature,
  search,
  sort,
  owner,
  showMap,
  isAuthenticated,
  onChange,
}: CatalogToolbarProps) => (
  <div className="flex flex-wrap items-center gap-x-4 gap-y-3.5 md:items-end md:gap-y-3">
    <FeatureFilter
      kind={kind}
      points={points}
      value={feature}
      onChange={(slug) => onChange({ feature: slug })}
    />
    <label className="flex h-11 w-full cursor-text items-center gap-2 rounded-lg border border-gray-border bg-white px-3 focus-within:border-grey md:w-auto md:flex-1 lg:w-[280px] lg:flex-none">
      <SearchIcon aria-hidden className="size-4 shrink-0 text-grey" />
      <span className="sr-only">Search {kindNoun(kind, 2)}</span>
      <input
        type="search"
        value={search}
        onChange={(event) => onChange({ search: event.target.value })}
        placeholder={
          kind === "training" ? "Name, #hashtag or STAC ID" : "Name or #hashtag"
        }
        className="h-full min-w-0 flex-1 bg-transparent text-sm text-dark outline-none placeholder:text-grey"
      />
    </label>
    <ChoiceMenu
      name="Show"
      labels={isAuthenticated ? OWNER_LABELS : VISITOR_LABELS}
      value={owner}
      onChange={(next) => onChange({ owner: next })}
    />
    <ChoiceMenu
      name="Sort"
      labels={
        kind === "training"
          ? SORT_LABELS
          : { ...SORT_LABELS, models: undefined }
      }
      value={sort}
      onChange={(next) => onChange({ sort: next })}
    />
    <div className="ml-auto flex h-11 shrink-0 items-center gap-4">
      {count !== undefined && (
        <p className="text-sm font-semibold text-dark" aria-live="polite">
          {count} {kindNoun(kind, count)}
        </p>
      )}
      <Switch
        checked={showMap}
        handleSwitchChange={() => onChange({ map: !showMap })}
      >
        <span className="text-sm">Show map</span>
      </Switch>
    </div>
  </div>
);

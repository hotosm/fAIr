import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "@/app/providers/auth-provider";
import { Head } from "@/components/seo";
import { Pagination } from "@/components/shared";
import { SkeletonWrapper } from "@/components/ui/skeleton";
import {
  CATALOG_PAGE_SIZE,
  ownerFilter,
  useCatalogPage,
  useMapPoints,
} from "@/features/dataset-catalog/api/catalog";
import { CatalogCard } from "@/features/dataset-catalog/components/catalog-card";
import { CatalogMap } from "@/features/dataset-catalog/components/catalog-map";
import { CatalogToolbar } from "@/features/dataset-catalog/components/catalog-toolbar";
import { useCatalogParams } from "@/features/dataset-catalog/hooks/use-catalog-params";
import type { CatalogKind, MapPoints } from "@/features/dataset-catalog/types";
import { kindNoun, listPath } from "@/features/dataset-catalog/utils/entries";
import { useTryFairParams } from "@/features/try-fair/hooks/use-try-fair-params";
import useDebounce from "@/hooks/use-debounce";
import { cn } from "@/utils";

const INTROS: Record<CatalogKind, string> = {
  training: "Imagery with labels, for training models.",
  predictions: "Features detected by AI models.",
};

const KindTabs = ({ active }: { active: CatalogKind }) => {
  const training = useMapPoints("training");
  const predictions = useMapPoints("predictions");
  const tabs = [
    { kind: "training", label: "Training", points: training.data },
    { kind: "predictions", label: "Predictions", points: predictions.data },
  ] as const;
  return (
    <div
      role="navigation"
      aria-label="Kind of dataset"
      className="mt-4 flex border-b border-gray-border md:mt-7"
    >
      {tabs.map(({ kind, label, points }) => (
        <Link
          key={kind}
          to={listPath(kind)}
          aria-current={kind === active ? "page" : undefined}
          className={cn(
            "-mb-px flex min-h-11 flex-1 items-center justify-center gap-1.5 border-b-2 px-4 text-sm font-medium md:flex-none",
            kind === active
              ? "border-primary text-dark"
              : "border-transparent text-grey",
          )}
        >
          {label}
          <span className="font-normal text-grey">
            {points?.features.length}
          </span>
        </Link>
      ))}
    </div>
  );
};

const GRID = "grid grid-cols-1 gap-4 md:grid-cols-2 md:gap-5 xl:grid-cols-4";

export const DatasetCatalogPage = ({ kind }: { kind: CatalogKind }) => {
  const { isAuthenticated, user } = useAuth();
  const { mappingMode } = useTryFairParams();
  const advanced = isAuthenticated && mappingMode === "advanced";
  const [params, setParams] = useCatalogParams();
  const { feature, search, offset, map: showMap } = params;
  const sort =
    kind === "predictions" && params.sort === "models" ? "stars" : params.sort;
  const debouncedSearch = useDebounce(search.trim(), 300);
  const [selectedId, setSelectedId] = useState<number | null>(null);

  const owner =
    isAuthenticated || params.owner === "pinned" ? params.owner : "all";
  const visibility = isAuthenticated ? params.visibility : "all";
  const filter = ownerFilter(owner, visibility, user?.osm_id);
  const list = useCatalogPage(kind, {
    ownerFilter: filter,
    category: feature,
    search: debouncedSearch,
    sort,
    offset,
  });
  const { data: points, isError: pointsFailed } = useMapPoints(
    kind,
    debouncedSearch,
    filter,
  );
  const shownPoints = useMemo(
    () =>
      points && {
        ...points,
        features: points.features.filter(
          (point): point is MapPoints<GeoJSON.Point>["features"][number] =>
            point.geometry !== null &&
            (!feature || point.properties.category === feature),
        ),
      },
    [points, feature],
  );

  useEffect(() => setSelectedId(null), [kind, feature, debouncedSearch]);

  const selectOnMap = useCallback((id: number | null) => {
    setSelectedId(id);
    // Below lg the cards are under the map, so scrolling to one would hide the map.
    if (!window.matchMedia("(min-width: 1024px)").matches) return;
    document
      .getElementById(`catalog-card-${id}`)
      ?.scrollIntoView({ block: "nearest" });
  }, []);

  const entries = list.data?.entries ?? [];
  const count = list.data?.count;
  const isPastTheEnd =
    !list.isPlaceholderData && !!count && offset > 0 && offset >= count;
  useEffect(() => {
    if (isPastTheEnd) setParams({ offset: 0 });
  }, [isPastTheEnd]);
  const pages = count !== undefined && count > CATALOG_PAGE_SIZE && (
    <Pagination
      offset={offset}
      setOffset={(next) => setParams({ offset: next })}
      pageLimit={CATALOG_PAGE_SIZE}
      totalLength={count}
      hasPrevPage={offset > 0}
      disablePrevPage={offset === 0}
      hasNextPage={offset + CATALOG_PAGE_SIZE < count}
      disableNextPage={offset + CATALOG_PAGE_SIZE >= count}
      isPlaceholderData={list.isPlaceholderData}
      showCountOnMobile
      centerOnMobile={false}
    />
  );

  const message =
    list.isError || (showMap && pointsFailed)
      ? `The ${kindNoun(kind, 2)} could not be loaded. Try again in a moment.`
      : count === 0
        ? debouncedSearch || feature || owner !== "all"
          ? `Your filters don't match any ${kindNoun(kind, 2)}.`
          : `There aren't any ${kindNoun(kind, 2)} yet.`
        : null;

  const cards = list.isPending
    ? Array.from({ length: CATALOG_PAGE_SIZE }, (_, index) => (
        <SkeletonWrapper key={index} skeletonClassName="h-80 rounded-xl">
          <div />
        </SkeletonWrapper>
      ))
    : entries.map((entry) => (
        <CatalogCard
          key={entry.id}
          entry={entry}
          advanced={advanced}
          selected={showMap && entry.id === selectedId}
          onSelect={showMap ? setSelectedId : undefined}
        />
      ));

  return (
    <div className="mb-20 mt-7 flex flex-col text-dark md:mt-12">
      <Head
        title={kind === "training" ? "Datasets" : "Predictions"}
        description={INTROS[kind]}
      />
      <h1 className="text-[32px] font-semibold leading-tight text-primary md:text-5xl">
        Datasets
      </h1>
      <p className="mt-2.5 max-w-[720px] text-base text-grey md:mt-4 md:text-lg">
        {INTROS[kind]}
      </p>
      <KindTabs active={kind} />
      <div className="mt-4 flex flex-col gap-5 md:mt-6">
        <CatalogToolbar
          kind={kind}
          points={points}
          count={count}
          feature={feature}
          search={search}
          sort={sort}
          owner={owner}
          visibility={visibility}
          showMap={showMap}
          isAuthenticated={isAuthenticated}
          onChange={(change) =>
            setParams("map" in change ? change : { ...change, offset: 0 })
          }
        />
        {message ? (
          <p role="status" className="py-16 text-center text-grey">
            {message}
          </p>
        ) : showMap ? (
          <div className="grid gap-4 lg:grid-cols-[300px_minmax(0,1fr)] xl:grid-cols-[676px_minmax(0,1fr)]">
            <div className="-mx-small h-[360px] overflow-hidden border-gray-border md:mx-0 md:rounded-md md:border lg:order-last lg:h-[640px]">
              {shownPoints && (
                <CatalogMap
                  kind={kind}
                  points={shownPoints}
                  selectedId={selectedId}
                  onSelect={selectOnMap}
                />
              )}
            </div>
            <div className="flex flex-col gap-2 lg:h-[640px]">
              <div className="grid min-h-0 flex-1 auto-rows-max gap-4 p-0.5 md:grid-cols-2 lg:grid-cols-1 lg:overflow-y-auto lg:pr-2 xl:grid-cols-2">
                {cards}
              </div>
              {pages}
            </div>
          </div>
        ) : (
          <>
            <div
              className={cn(GRID, list.isPlaceholderData && "opacity-60")}
              aria-busy={list.isFetching}
            >
              {cards}
            </div>
            {pages}
          </>
        )}
      </div>
    </div>
  );
};

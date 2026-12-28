import { ChevronDownIcon } from "@/components/ui/icons";
import { PAGE_LIMIT } from "@/components/shared/pagination";
import {
  ChoiceMenu,
  DATE_SORT_LABELS,
} from "@/components/shared/filters/choice-menu";
import {
  NEWEST_FIRST,
  OLDEST_FIRST,
} from "@/features/user-profile/hooks/use-predictions";
import { TQueryParams } from "@/types";
import { SEARCH_PARAMS } from "@/utils/search-params";
import { cn } from "@/utils";

type MapRequestsToolbarProps = {
  count: number;
  query: TQueryParams;
  updateQuery: (params: TQueryParams) => void;
  hasNextPage: boolean;
  hasPrevPage: boolean;
  disabled?: boolean;
};

const Chevron = ({ className }: { className?: string }) => (
  <ChevronDownIcon className={cn("size-3", className)} />
);

export const MapRequestsToolbar = ({
  count,
  query,
  updateQuery,
  hasNextPage,
  hasPrevPage,
  disabled = false,
}: MapRequestsToolbarProps) => {
  const offset = Number(query[SEARCH_PARAMS.offset] ?? 0);
  const currentOrdering = query[SEARCH_PARAMS.ordering] as string | undefined;

  const rangeStart = count === 0 ? 0 : offset + 1;
  const rangeEnd = Math.min(offset + PAGE_LIMIT, count);

  const goToPage = (nextOffset: number) =>
    updateQuery({ [SEARCH_PARAMS.offset]: Math.max(0, nextOffset) });

  return (
    <div className="flex flex-col gap-x-5 gap-y-3 sm:flex-row sm:items-center sm:justify-between">
      <p className="text-body-3 font-semibold text-dark">
        {count} Map Request{count === 1 ? "" : "s"}
      </p>

      <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
        <ChoiceMenu
          name="Sort"
          labels={DATE_SORT_LABELS}
          value={currentOrdering === OLDEST_FIRST ? "oldest" : "newest"}
          onChange={(next) =>
            updateQuery({
              [SEARCH_PARAMS.ordering]:
                next === "oldest" ? OLDEST_FIRST : NEWEST_FIRST,
              [SEARCH_PARAMS.offset]: 0,
            })
          }
        />

        {/* Pagination */}
        <div className="flex items-center gap-x-2 text-body-3 text-grey">
          <span className="whitespace-nowrap">
            {rangeStart}-{rangeEnd} of {count}
          </span>
          <button
            type="button"
            aria-label="Previous page"
            disabled={!hasPrevPage || disabled}
            onClick={() => goToPage(offset - PAGE_LIMIT)}
            className="p-1 text-dark disabled:opacity-30 disabled:cursor-not-allowed"
          >
            <Chevron className="rotate-90" />
          </button>
          <button
            type="button"
            aria-label="Next page"
            disabled={!hasNextPage || disabled}
            onClick={() => goToPage(offset + PAGE_LIMIT)}
            className="p-1 text-dark disabled:opacity-30 disabled:cursor-not-allowed"
          >
            <Chevron className="-rotate-90" />
          </button>
        </div>
      </div>
    </div>
  );
};

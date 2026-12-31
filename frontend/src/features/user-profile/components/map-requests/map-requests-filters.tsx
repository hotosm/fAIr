import { SearchIcon } from "@/components/ui/icons/search-icon";
import {
  ChoiceMenu,
  VISIBILITY_LABELS,
} from "@/components/shared/filters/choice-menu";
import { useGetFeaturesToMap } from "@/features/try-fair/api/features-to-map";
import { TQueryParams } from "@/types";
import { SEARCH_PARAMS } from "@/utils/search-params";

export const MapRequestsFilters = ({
  query,
  updateQuery,
}: {
  query: TQueryParams;
  updateQuery: (params: TQueryParams) => void;
}) => {
  const searchValue = (query[SEARCH_PARAMS.searchQuery] as string) ?? "";
  const { data: categories } = useGetFeaturesToMap();
  const categoryLabels: Record<string, string> = {
    all: "All",
    ...Object.fromEntries(
      (categories?.results ?? []).map((category) => [
        category.slug,
        category.label,
      ]),
    ),
  };
  const category = (query.category as string) || "all";
  const visibility = ((query.visibility as string) ||
    "all") as keyof typeof VISIBILITY_LABELS;

  return (
    <div className="flex flex-wrap items-center gap-3">
      <div className="flex min-h-11 items-center gap-2 rounded-lg border border-gray-border bg-white px-3">
        <SearchIcon className="size-4 text-grey" />
        <input
          type="text"
          value={searchValue}
          onChange={(event) =>
            updateQuery({ [SEARCH_PARAMS.searchQuery]: event.target.value })
          }
          placeholder="Search"
          className="w-40 bg-transparent text-body-3 text-dark outline-none placeholder:text-grey sm:w-56"
        />
      </div>
      <ChoiceMenu
        name="Category"
        labels={categoryLabels}
        value={
          Object.prototype.hasOwnProperty.call(categoryLabels, category)
            ? category
            : "all"
        }
        outlined
        onChange={(next) =>
          updateQuery({
            category: next === "all" ? "" : next,
            [SEARCH_PARAMS.offset]: 0,
          })
        }
      />
      <ChoiceMenu
        name="Visibility"
        labels={VISIBILITY_LABELS}
        value={
          Object.prototype.hasOwnProperty.call(VISIBILITY_LABELS, visibility)
            ? visibility
            : "all"
        }
        outlined
        onChange={(next) =>
          updateQuery({
            visibility: next === "all" ? "" : next,
            [SEARCH_PARAMS.offset]: 0,
          })
        }
      />
    </div>
  );
};

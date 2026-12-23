import { Link } from "@/components/ui/link";
import { APPLICATION_ROUTES } from "@/constants/routes";
import { cn } from "@/utils";
import { MapRequestsTable } from "./map-requests-table";
import { OverviewEmptyState } from "./overview-empty-state";
import { useRecentMapRequests } from "./use-recent-map-requests";
import { ChevronDownIcon } from "@/components/ui/icons";
import { MapRequestsActionsMenu } from "../map-requests/map-requests-actions-menu";

export const MapRequestsSection = ({
  title = "Map Requests",
  className,
}: {
  title?: string;
  className?: string;
}) => {
  const { requests, isPending, isError, isEmpty } = useRecentMapRequests();

  return (
    <section
      className={cn(
        "min-w-0 rounded-lg border border-gray-border bg-frosted-blue p-4 sm:p-6",
        className,
      )}
    >
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-dark">{title}</h2>
        <Link
          href={APPLICATION_ROUTES.PROFILE_OFFLINE_PREDICTIONS}
          nativeAnchor={false}
          title="View all map requests"
          // Phones: same as Mapping History's View All.
          className="flex items-center gap-x-2 text-sm text-dark sm:text-xs sm:text-grey sm:hover:text-dark"
        >
          <span>View All</span>
          <ChevronDownIcon
            className="size-3 -rotate-90 text-dark"
            aria-hidden="true"
          />
        </Link>
      </div>

      <div className="bg-fros">
        {isEmpty && !isPending && !isError ? (
          <OverviewEmptyState message="You haven't made a map request yet." />
        ) : (
          <MapRequestsTable
            requests={requests}
            isPending={isPending}
            isError={isError}
            renderRowMenu={(prediction) => (
              <MapRequestsActionsMenu prediction={prediction} />
            )}
          />
        )}
      </div>
    </section>
  );
};

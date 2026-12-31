import { useAuth } from "@/app/providers/auth-provider";
import { Head } from "@/components/seo";
import { APPLICATION_ROUTES } from "@/constants/routes";
import { useNavigate } from "react-router-dom";
import { MapRequestsTable } from "@/features/user-profile/components/overview/map-requests-table";
import { MapRequestsHeader } from "@/features/user-profile/components/map-requests/map-requests-header";
import { MapRequestsFilters } from "@/features/user-profile/components/map-requests/map-requests-filters";
import { MapRequestsToolbar } from "@/features/user-profile/components/map-requests/map-requests-toolbar";
import { MapRequestsActionsMenu } from "@/features/user-profile/components/map-requests/map-requests-actions-menu";
import { useOfflinePredictionsQueryParams } from "@/features/user-profile/hooks/use-predictions";
import { TNewOfflinePrediction } from "@/types";
import useScreenSize from "@/hooks/use-screen-size";
import { OverviewEmptyState } from "@/features/user-profile/components/overview/overview-empty-state";
import { Link } from "@/components/ui/link";
import { SEARCH_PARAMS } from "@/utils/search-params";

export const UserProfileOfflinePredictionsPage = () => {
  const { user } = useAuth();
  const navigate = useNavigate();

  const viewResult = (prediction: TNewOfflinePrediction) =>
    navigate(
      APPLICATION_ROUTES.MAP_REQUEST_RESULT.replace(
        ":id",
        String(prediction.id),
      ),
      { state: { prediction } },
    );

  const { data, isError, isPending, isPlaceholderData, query, updateQuery } =
    useOfflinePredictionsQueryParams(user.osm_id);
  const { isSmallViewport } = useScreenSize();
  const hasNextPage = Boolean(data?.hasNext) && !isPlaceholderData;
  const hasPrevPage = Boolean(data?.hasPrev);
  const hasNoRequests =
    !isPending &&
    !isError &&
    data?.count === 0 &&
    !query[SEARCH_PARAMS.searchQuery] &&
    !query.category &&
    !query.visibility;

  const toolbar = (
    <MapRequestsToolbar
      count={data?.count ?? 0}
      query={query}
      updateQuery={updateQuery}
      hasNextPage={hasNextPage}
      hasPrevPage={hasPrevPage}
      disabled={isError || isPending}
    />
  );

  return (
    <>
      {/* {activePrediction && (
        <CreateMapswipeProjectDialog
          isOpened={isMapSwipeProjectCreationDialogOpened}
          closeDialog={closeMapSwipeProjectCreationDialog}
          predictionResult={activePrediction}
          openProjectStatus={handleCreateOrViewMapSwipeProject}
        />
      )} */}
      {/* {activePrediction && (
        <MapswipeProjectStatusDialog
          isOpen={isMapSwipeProjectStatusDialogOpened}
          onClose={closeMapSwipeProjectStatusDialog}
          mapSwipeProjectId={activePrediction.mapswipe_project_id as string}
          handleMapSwipeProjectResultMapModal={
            handleMapSwipeProjectResultMapModal
          }
        />
      )} */}

      {/* {activePrediction && MapSwipeResultsPmtiles && (
        <MapSwipeProjectResultMapDrawer
          tileServiceUrl={activePrediction.image_uri}
          predictionId={activePrediction.id}
          isOpened={isMapSwipeProjectResultMapOpened}
          closeDialog={handleCloseMapSwipeProjectResultMapModal}
          pmtilesUrl={MapSwipeResultsPmtiles}
        />
      )}
     */}

      <Head title="Map Requests" />
      <div className="space-y-6 h-full">
        <MapRequestsHeader />

        {!isSmallViewport && (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <MapRequestsFilters query={query} updateQuery={updateQuery} />
            {toolbar}
          </div>
        )}

        {hasNoRequests ? (
          <OverviewEmptyState message="You haven't made a map request yet.">
            <p className="text-[#687075] text-sm">
              To map a larger area, select Request larger area on Start Mapping.
            </p>
            <Link
              href={APPLICATION_ROUTES.TRY_FAIR}
              nativeAnchor={false}
              title="Go to Start Mapping"
              className="text-sm font-medium text-primary underline"
            >
              Go to Start Mapping
            </Link>
          </OverviewEmptyState>
        ) : (
          <MapRequestsTable
            requests={data?.results ?? []}
            isError={isError}
            isPending={isPending}
            onViewResult={viewResult}
            mobileCardTone="grey"
            renderRowMenu={(prediction) => (
              <MapRequestsActionsMenu prediction={prediction} />
            )}
          />
        )}

        {/* Phones: just the list, with paging below it only when needed. */}
        {isSmallViewport && (hasNextPage || hasPrevPage) && toolbar}
      </div>
    </>
  );
};

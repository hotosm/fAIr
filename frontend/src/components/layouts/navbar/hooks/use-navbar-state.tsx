import { matchPath, useLocation } from "react-router-dom";
import { useAuth } from "@/app/providers/auth-provider";
import { APPLICATION_ROUTES } from "@/constants";

export const isUnder = (pathname: string, base: string) =>
  pathname === base || pathname.startsWith(`${base}/`);

export function useNavbarState() {
  const { pathname } = useLocation();
  const { isAuthenticated } = useAuth();

  const isTryFair =
    isUnder(pathname, APPLICATION_ROUTES.TRY_FAIR) ||
    Boolean(matchPath(APPLICATION_ROUTES.TRY_FAIR_PROJECT, pathname));
  const isProfile = isUnder(pathname, APPLICATION_ROUTES.PROFILE_BASE);
  const isMapRequests = isUnder(pathname, APPLICATION_ROUTES.MAP_REQUEST_BASE);
  const isMapRequestResult = Boolean(
    matchPath(APPLICATION_ROUTES.MAP_REQUEST_RESULT, pathname),
  );
  const isDatasets = isUnder(pathname, APPLICATION_ROUTES.DATASETS);

  return {
    isAuthenticated,
    isTryFair,
    isProfile,
    isMapRequests,
    isMapRequestResult,

    // use this approach to specify what shows where, if a new condition is to be added, you can add it here
    showBackButton: isMapRequests,
    showDashboardLink: isAuthenticated && isTryFair,
    showDesktopLinks: !isTryFair && !isProfile,
    showMobileLinks: !isTryFair,
    // try fAIr and Datasets show it to everyone (disabled when signed out).
    showMappingMode:
      isTryFair ||
      isDatasets ||
      (isAuthenticated && (isProfile || isMapRequestResult)),
    showMobileMappingMode: isAuthenticated && isDatasets,
    showNotifications: isAuthenticated,
  };
}

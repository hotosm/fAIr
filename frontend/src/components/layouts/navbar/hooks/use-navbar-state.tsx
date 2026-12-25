import { matchPath, useLocation } from "react-router-dom";
import { useAuth } from "@/app/providers/auth-provider";
import { APPLICATION_ROUTES } from "@/constants";

const isUnder = (pathname: string, base: string) =>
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

  return {
    isAuthenticated,
    isTryFair,
    isProfile,
    isMapRequests,
    isMapRequestResult,

    // use this approach to specify what shows where, if a new condition is to be added, you can add it here
    // Keep navigation available on long informational pages without taking
    // space from mapping tools or other application-specific layouts.
    isSticky:
      Boolean(matchPath(APPLICATION_ROUTES.HOMEPAGE, pathname)) ||
      Boolean(matchPath(APPLICATION_ROUTES.ABOUT, pathname)) ||
      Boolean(matchPath(APPLICATION_ROUTES.LEARN_BASE, pathname)) ||
      Boolean(matchPath(`${APPLICATION_ROUTES.LEARN_BASE}/:slug`, pathname)),
    showBackButton: isMapRequests,
    showDashboardLink: isAuthenticated && isTryFair,
    showDesktopLinks: !isTryFair && !isProfile,
    showMobileLinks: !isTryFair,
    // try fAIr shows it to everyone (disabled when signed out).
    showMappingMode:
      isTryFair || (isAuthenticated && (isProfile || isMapRequestResult)),
    showNotifications: isAuthenticated,
  };
}

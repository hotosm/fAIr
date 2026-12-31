import styles from "@/components/layouts/navbar/navbar.module.css";
import { Drawer } from "@/components/ui/drawer";
import { DrawerPlacements } from "@/enums";
import { HamburgerIcon } from "@/assets/svgs";
import { Image } from "@/components/ui/image";
import { DashboardLink } from "./dashboard-link";
import { NavLogo } from "@/components/layouts";
import { APPLICATION_ROUTES, SHARED_CONTENT } from "@/constants";
import { useAuth } from "@/app/providers/auth-provider";
import { useLocation, useMatch, useNavigate } from "react-router-dom";
import { useState } from "react";
// import { UserNotifications } from "@/features/user-profile/components/notifications/user-notifications";
import { AUTH_PROVIDER, FRONTEND_URL } from "@/config";
import "@hotosm/ui/dist/components/tool-menu/tool-menu.js";
import MappingMode from "@/features/try-fair/components/mapping-mode";
import { ShareProjectModal } from "@/features/try-fair/components/modals/share-project-modal";
import {
  MapRequestNavLinks,
  mapRequestShareNote,
} from "@/features/user-profile/components/map-requests/map-request-nav-links";
import { NavBarLinks } from "@/components/layouts/navbar/navbar-links";
import {
  MobileAuthSection,
  DesktopAuthSection,
} from "@/components/layouts/navbar/device-navbars";
import { BackButton } from "@/components/ui/button";
import { useNavbarState } from "@/components/layouts/navbar/hooks/use-navbar-state";
import { CloudSaveStatus } from "@/components/layouts/navbar/cloud-save-status";
import { useGetSinglePrediction } from "@/features/user-profile/hooks/use-predictions";
import type { TOfflinePrediction } from "@/types";
import { getPredictionName } from "@/features/user-profile/components/overview/map-request-fields";

const IS_HANKO_AUTH = AUTH_PROVIDER === "hanko";

if (IS_HANKO_AUTH) {
  import("@hotosm/hanko-auth");
}

export const NavBar = () => {
  const [open, setOpen] = useState(false);
  const { isAuthenticated } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const {
    showBackButton,
    showMappingMode,
    showMobileMappingMode,
    isMapRequestResult,
  } = useNavbarState();
  const resultMatch = useMatch(APPLICATION_ROUTES.MAP_REQUEST_RESULT);
  const initialPrediction = (
    location.state as { prediction?: TOfflinePrediction } | null
  )?.prediction;
  const { data: prediction } = useGetSinglePrediction(
    resultMatch?.params.id,
    isMapRequestResult ? initialPrediction : undefined,
  );
  const resultTitle = prediction
    ? getPredictionName(prediction)
    : "Map Request Result";

  const isTryFairPage = location.pathname.includes(APPLICATION_ROUTES.TRY_FAIR);
  const isProfilePage = location.pathname.includes(
    APPLICATION_ROUTES.PROFILE_BASE,
  );
  const returnTo = `${FRONTEND_URL}${location.pathname}${location.search}${location.hash}`;

  return (
    <>
      <Drawer
        open={open}
        setOpen={setOpen}
        placement={DrawerPlacements.TOP}
        className={styles.navDrawer}
      >
        <div className={styles.drawerContentContainer}>
          <div className={styles.drawerHeaderContainer}>
            <NavLogo />

            <button
              onClick={() => setOpen(false)}
              className={styles.closeButton}
            >
              &#x2715;
            </button>
          </div>

          <div className={styles.navLinksContainer}>
            <NavBarLinks className={styles.mobileNavLinks} setOpen={setOpen} />
          </div>

          <div className={styles.loginButtonContainer}>
            {isAuthenticated && (
              <DashboardLink
                className="!w-[17.5rem] flex !h-[40px] !text-center !rounded-lg"
                onClick={() => setOpen(false)}
              />
            )}
            <MobileAuthSection
              isAuthenticated={isAuthenticated}
              isTryFairPage={isTryFairPage}
              returnTo={returnTo}
              navigate={navigate}
              setOpen={setOpen}
            />
          </div>
        </div>
      </Drawer>

      <nav
        className={`${styles.nav} relative app-padding z-30 py-1 border-b border-gray-border`}
      >
        <div className="min-w-0 flex-1 flex gap-4 items-center justify-start">
          {showBackButton && (
            <BackButton showText={false} className="shrink-0" />
          )}
          {(!showBackButton || isMapRequestResult) && <NavLogo />}

          {isMapRequestResult && (
            <h1
              className="truncate text-base font-medium text-ink"
              title={resultTitle}
            >
              {resultTitle}
            </h1>
          )}

          <CloudSaveStatus />
        </div>

        <div
          className={
            isMapRequestResult
              ? "hidden"
              : "flex-1 hidden sm:flex items-center justify-center"
          }
        >
          {!isTryFairPage && !isProfilePage && !isMapRequestResult && (
            <NavBarLinks className={styles.webNavLinks} />
          )}
        </div>

        <div
          className={`hidden ${isMapRequestResult ? "shrink-0" : "flex-1"} items-center justify-end gap-x-6 sm:flex`}
        >
          {showMappingMode && <MappingMode />}
          {isMapRequestResult && <MapRequestNavLinks prediction={prediction} />}
          <DesktopAuthSection
            isAuthenticated={isAuthenticated}
            isTryFairPage={isTryFairPage}
            returnTo={returnTo}
            navigate={navigate}
          />
          {IS_HANKO_AUTH && <hotosm-tool-menu></hotosm-tool-menu>}
        </div>

        {/* Phones: menu and HOT apps; Dashboard lives in the menu. */}
        <div className="flex items-center gap-x-3 sm:hidden">
          {showMobileMappingMode && <MappingMode />}
          <button
            className={styles.hamburgerMenu}
            onClick={() => setOpen(true)}
          >
            <Image
              src={HamburgerIcon}
              alt={SHARED_CONTENT.navbar.hamburgerMenuAlt}
              title={SHARED_CONTENT.navbar.hamburgerMenuTitle}
              width="20px"
              height="20px"
            />
          </button>
          {IS_HANKO_AUTH && <hotosm-tool-menu></hotosm-tool-menu>}
        </div>
      </nav>
      <ShareProjectModal
        note={isMapRequestResult ? mapRequestShareNote(prediction) : undefined}
      />
    </>
  );
};

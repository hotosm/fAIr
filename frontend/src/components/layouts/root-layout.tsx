import { APPLICATION_ROUTES, MODELS_ROUTES } from "@/constants";
import { Banner } from "@/components/ui/banner";
import { Footer } from "@/components/layouts";
import { HotTracking } from "@/components/shared";
import { NavBar } from "@/components/layouts";
import { Outlet, useLocation, useParams } from "react-router-dom";
import { useEffect, useState } from "react";
import { useScrollToTop } from "@/hooks/use-scroll-to-element";
import { BANNER_TIMEOUT_DURATION } from "@/config";

export const RootLayout = () => {
  const { pathname } = useLocation();
  const { scrollToTop } = useScrollToTop();

  /**
   * Scroll to top on pages switch.
   */
  useEffect(() => {
    scrollToTop();
  }, [pathname]);
  const [showBanner, setShowBanner] = useState<boolean>(false);

  /**
   * Show the banner after 3 seconds.
   */
  useEffect(() => {
    const bannerTimer = setTimeout(() => {
      setShowBanner(true);
    }, BANNER_TIMEOUT_DURATION);

    return () => clearTimeout(bannerTimer);
  }, []);

  /**
   * Get the model id from the URL. If it exists,
   * we can safely assume the user is in edit mode.
   * Therefore, we can disable the footer.
   */
  const { modelId } = useParams();
  // Map pages fill the screen below the navbar, whatever its height.
  const isFullScreenMap =
    pathname.startsWith(APPLICATION_ROUTES.TRY_FAIR) ||
    pathname.startsWith(`${APPLICATION_ROUTES.MAP_REQUEST_BASE}/`);

  return (
    <>
      <HotTracking />
      <main
        className={`${isFullScreenMap ? "h-dvh" : "min-h-screen"} relative flex flex-col`}
      >
        {!pathname.includes(APPLICATION_ROUTES.AUTH_CALLBACK) &&
          !pathname.includes(APPLICATION_ROUTES.EMAIL_VERIFICATION_CALLBACK) &&
          !pathname.includes(APPLICATION_ROUTES.START_MAPPING_BASE) &&
          !pathname.includes(MODELS_ROUTES.CREATE_MODEL_BASE) &&
          !pathname.includes(APPLICATION_ROUTES.TRY_FAIR) &&
          !modelId && <>{showBanner && <Banner />}</>}

        {!pathname.includes(APPLICATION_ROUTES.AUTH_CALLBACK) &&
          !pathname.includes(APPLICATION_ROUTES.EMAIL_VERIFICATION_CALLBACK) &&
          !pathname.includes(APPLICATION_ROUTES.START_MAPPING_BASE) && (
            <>
              <NavBar />
            </>
          )}

        <div
          // Disable global padding on landing page.
          className={`flex-1 mx-auto w-full ${pathname.includes(APPLICATION_ROUTES.PROFILE_BASE) ? "flex flex-col" : ""} ${isFullScreenMap ? "flex min-h-0 flex-col" : ""} ${pathname === APPLICATION_ROUTES.HOMEPAGE ? "" : "app-padding"} ${pathname.includes(MODELS_ROUTES.CREATE_MODEL_BASE) || modelId ? "bg-frosted-blue" : ""}`}
        >
          <Outlet />
        </div>
        {!pathname.includes(APPLICATION_ROUTES.START_MAPPING_BASE) &&
          !pathname.includes(MODELS_ROUTES.CREATE_MODEL_BASE) &&
          !modelId &&
          !pathname.includes(APPLICATION_ROUTES.TRY_FAIR) &&
          !pathname.includes(APPLICATION_ROUTES.AUTH_CALLBACK) &&
          !pathname.includes(APPLICATION_ROUTES.PROFILE_BASE) &&
          !pathname.includes(APPLICATION_ROUTES.MAP_REQUEST_BASE) &&
          !pathname.includes(
            APPLICATION_ROUTES.EMAIL_VERIFICATION_CALLBACK,
          ) && <Footer />}
      </main>
    </>
  );
};

import "@hotosm/ui/dist/components/tracking/tracking.js";
import {
  HOT_TRACKING_HTML_TAG_NAME,
  MATOMO_APP_DOMAIN,
  MATOMO_ID,
  MATOMO_TRACKING_URL,
} from "@/config";
import { useEffect } from "react";

export const HotTracking = () => {
  useEffect(() => {
    if (document.getElementsByTagName(HOT_TRACKING_HTML_TAG_NAME).length > 0)
      return;

    const hotTracking = document.createElement(HOT_TRACKING_HTML_TAG_NAME);
    hotTracking.setAttribute("site-id", MATOMO_ID);
    hotTracking.setAttribute("domain", MATOMO_APP_DOMAIN);
    hotTracking.setAttribute("matomourl", MATOMO_TRACKING_URL);

    document.body.appendChild(hotTracking);
  }, []);

  return null;
};

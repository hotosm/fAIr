import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  HOT_TRACKING_HTML_TAG_NAME,
  MATOMO_APP_DOMAIN,
  MATOMO_ID,
  MATOMO_TRACKING_URL,
} from "@/config";

vi.mock("@hotosm/ui/dist/components/tracking/tracking.js", () => ({}));

import { HotTracking } from "../hot-tracking";

afterEach(() => {
  cleanup();
  for (const el of Array.from(
    document.getElementsByTagName(HOT_TRACKING_HTML_TAG_NAME),
  )) {
    el.remove();
  }
});

describe("HotTracking", () => {
  it("mounts <hot-tracking> with v4 attributes and no banner class or force flag", () => {
    render(<HotTracking />);

    const elements = document.getElementsByTagName(HOT_TRACKING_HTML_TAG_NAME);
    expect(elements).toHaveLength(1);

    const el = elements[0];
    expect(el.getAttribute("site-id")).toBe(MATOMO_ID);
    expect(el.getAttribute("domain")).toBe(MATOMO_APP_DOMAIN);
    expect(el.getAttribute("matomourl")).toBe(MATOMO_TRACKING_URL);
    expect(el.hasAttribute("force")).toBe(false);
    expect(el.classList.contains("hot-matomo")).toBe(false);
  });

  it("does not append duplicate <hot-tracking> elements across renders", () => {
    const { rerender } = render(<HotTracking />);
    rerender(<HotTracking />);
    render(<HotTracking />);

    expect(
      document.getElementsByTagName(HOT_TRACKING_HTML_TAG_NAME),
    ).toHaveLength(1);
  });
});

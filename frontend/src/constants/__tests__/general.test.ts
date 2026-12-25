import { describe, expect, it } from "vitest";
import { isNavigationRouteEnabled } from "../general";

describe("isNavigationRouteEnabled()", () => {
  it.each(["/ai-models", "/ai-models/3", "/resources"])(
    "disables %s, a disabled top-level item",
    (pathname) => {
      expect(isNavigationRouteEnabled(pathname)).toBe(false);
    },
  );

  it.each([
    "/",
    "/datasets",
    "/datasets/predictions/12",
    "/learn",
    "/about",
    "/try-fair",
    "/profile/map-requests",
  ])("keeps %s enabled", (pathname) => {
    expect(isNavigationRouteEnabled(pathname)).toBe(true);
  });
});

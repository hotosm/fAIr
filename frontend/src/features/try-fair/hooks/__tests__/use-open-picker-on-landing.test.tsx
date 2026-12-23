import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SavedUserState } from "@/features/try-fair/api/user-state";
import { useOpenPickerOnLanding } from "@/features/try-fair/hooks/use-open-picker-on-landing";

const auth = { isAuthenticated: false, isAuthLoading: false };
vi.mock("@/app/providers/auth-provider", () => ({ useAuth: () => auth }));

const land = (
  search: string,
  mode: "basic" | "advanced" = "basic",
  project?: SavedUserState,
) => {
  window.history.replaceState(null, "", `/try-fair${search}`);
  const openPicker = vi.fn();
  const hook = renderHook(
    ({ mappingMode }) =>
      useOpenPickerOnLanding(project, mappingMode, openPicker, false),
    { initialProps: { mappingMode: mode } },
  );
  return { openPicker, ...hook };
};

describe("useOpenPickerOnLanding", () => {
  beforeEach(() => {
    auth.isAuthenticated = false;
    auth.isAuthLoading = false;
  });
  afterEach(() => window.history.replaceState(null, "", "/"));

  it("opens the picker once on a bare link in Basic", () => {
    const { openPicker, rerender } = land("");
    rerender({ mappingMode: "advanced" });
    expect(openPicker).toHaveBeenCalledOnce();
  });

  it("opens on the map for links with params and saved projects", () => {
    expect(land("?model=trees").openPicker).not.toHaveBeenCalled();
    expect(
      land("", "basic", {} as SavedUserState).openPicker,
    ).not.toHaveBeenCalled();
  });

  it("opens on the map for a signed-in Advanced user", () => {
    auth.isAuthenticated = true;
    expect(land("", "advanced").openPicker).not.toHaveBeenCalled();
  });

  it("treats a signed-out user with a stored Advanced choice as Basic", () => {
    expect(land("", "advanced").openPicker).toHaveBeenCalledOnce();
  });

  it.each([
    ["is still busy when", true],
    ["was busy before", false],
  ])("stays closed if the user %s sign-in resolves", (_, busyAtResolve) => {
    auth.isAuthLoading = true;
    window.history.replaceState(null, "", "/try-fair");
    const openPicker = vi.fn();
    const { rerender } = renderHook(
      ({ started }) =>
        useOpenPickerOnLanding(undefined, "basic", openPicker, started),
      { initialProps: { started: false } },
    );
    rerender({ started: true });
    rerender({ started: busyAtResolve });
    auth.isAuthLoading = false;
    rerender({ started: busyAtResolve });
    expect(openPicker).not.toHaveBeenCalled();
  });

  it("waits for sign-in to resolve before deciding", () => {
    auth.isAuthLoading = true;
    const { openPicker, rerender } = land("", "advanced");
    expect(openPicker).not.toHaveBeenCalled();
    auth.isAuthLoading = false;
    auth.isAuthenticated = true;
    rerender({ mappingMode: "advanced" });
    expect(openPicker).not.toHaveBeenCalled();
  });
});

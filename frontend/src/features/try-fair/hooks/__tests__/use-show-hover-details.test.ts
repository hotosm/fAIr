import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const loadFreshModule = async () => {
  vi.resetModules();
  return import("@/features/try-fair/hooks/use-show-hover-details");
};

afterEach(() => {
  localStorage.clear();
});

describe("useShowHoverDetails", () => {
  it("starts on in a browser that never chose", async () => {
    const { useShowHoverDetails } = await loadFreshModule();
    const { result } = renderHook(() => useShowHoverDetails());
    expect(result.current).toBe(true);
  });

  it("keeps the user's choice after a reload", async () => {
    const first = await loadFreshModule();
    act(() => first.setShowHoverDetails(false));

    const afterReload = await loadFreshModule();
    const { result } = renderHook(() => afterReload.useShowHoverDetails());
    expect(result.current).toBe(false);
  });

  it("updates a mounted reader when the user switches it", async () => {
    const { setShowHoverDetails, useShowHoverDetails } =
      await loadFreshModule();
    const { result } = renderHook(() => useShowHoverDetails());
    act(() => setShowHoverDetails(false));
    expect(result.current).toBe(false);
  });
});

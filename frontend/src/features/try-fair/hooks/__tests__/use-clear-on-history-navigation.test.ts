import { renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { useClearOnHistoryNavigation } from "@/features/try-fair/hooks/use-clear-on-history-navigation";

describe("useClearOnHistoryNavigation", () => {
  it("clears the shown result when the user goes Back or Forward", () => {
    const clearResults = vi.fn();
    renderHook(() => useClearOnHistoryNavigation(clearResults));

    window.dispatchEvent(new PopStateEvent("popstate"));

    expect(clearResults).toHaveBeenCalledOnce();
  });

  it("stops listening when the page closes", () => {
    const clearResults = vi.fn();
    const { unmount } = renderHook(() =>
      useClearOnHistoryNavigation(clearResults),
    );
    unmount();

    window.dispatchEvent(new PopStateEvent("popstate"));

    expect(clearResults).not.toHaveBeenCalled();
  });
});

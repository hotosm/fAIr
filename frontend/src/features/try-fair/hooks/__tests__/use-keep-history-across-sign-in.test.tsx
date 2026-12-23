import { cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PredictionHistoryEntry } from "@/features/try-fair/api/user-state";
import { useKeepHistoryAcrossSignIn } from "@/features/try-fair/hooks/use-keep-history-across-sign-in";
import { readHistoryKeptInTab } from "@/features/try-fair/utils/prediction-history";

const auth = { isAuthenticated: false, isAuthLoading: false };
vi.mock("@/app/providers/auth-provider", () => ({ useAuth: () => auth }));

const PAGE = "/try-fair?model=a";
const history = [{ id: "1" } as PredictionHistoryEntry];

const leavePage = () => window.dispatchEvent(new Event("pagehide"));

describe("useKeepHistoryAcrossSignIn", () => {
  beforeEach(() => {
    auth.isAuthenticated = false;
    auth.isAuthLoading = false;
    window.history.replaceState(null, "", PAGE);
  });
  afterEach(() => {
    cleanup();
    sessionStorage.clear();
    window.history.replaceState(null, "", "/");
  });

  it("keeps signed-out results when the page is left", () => {
    renderHook(() => useKeepHistoryAcrossSignIn(history, "1", false));
    leavePage();
    expect(readHistoryKeptInTab(PAGE)?.history).toEqual(history);
  });

  it("keeps nothing while sign-in is still loading", () => {
    auth.isAuthLoading = true;
    renderHook(() => useKeepHistoryAcrossSignIn(history, "1", false));
    leavePage();
    expect(readHistoryKeptInTab(PAGE)).toBeNull();
  });

  it("keeps nothing from a saved project", () => {
    renderHook(() => useKeepHistoryAcrossSignIn(history, "1", true));
    leavePage();
    expect(readHistoryKeptInTab(PAGE)).toBeNull();
  });

  it("keeps nothing after a logout, so the account's results stay out of the tab", () => {
    auth.isAuthenticated = true;
    const { rerender } = renderHook(() =>
      useKeepHistoryAcrossSignIn(history, "1", false),
    );
    auth.isAuthenticated = false;
    rerender();
    leavePage();
    expect(readHistoryKeptInTab(PAGE)).toBeNull();
  });
});

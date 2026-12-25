import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useResultFeatures } from "@/features/user-profile/components/map-requests/map-request-result-map";
import { showErrorToast } from "@/utils";

vi.mock("@/utils", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/utils")>()),
  showErrorToast: vi.fn(),
}));

const renderResultFeatures = () => {
  const client = new QueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return renderHook(
    () => useResultFeatures("https://results.example/predictions.geojson"),
    { wrapper },
  );
};

describe("useResultFeatures", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.mocked(showErrorToast).mockClear();
  });

  it("tells the user when the results server can't be reached", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
    );
    const { result } = renderResultFeatures();

    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(showErrorToast).toHaveBeenCalledExactlyOnceWith(
      undefined,
      "Couldn't load the results. Reload the page to try again.",
    );
  });

  it("tells the user when the results request fails", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response(null, { status: 404 })),
    );
    const { result } = renderResultFeatures();

    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(showErrorToast).toHaveBeenCalledExactlyOnceWith(
      undefined,
      "Couldn't load the results. Reload the page to try again.",
    );
  });
});

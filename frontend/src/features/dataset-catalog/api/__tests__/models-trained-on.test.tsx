import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { useModelsTrainedOn } from "@/features/dataset-catalog/api/catalog";
import { apiClient } from "@/services";

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient()}>
    {children}
  </QueryClientProvider>
);

afterEach(() => vi.restoreAllMocks());

it("asks for the owner's unpublished models trained on the dataset too", async () => {
  const get = vi
    .spyOn(apiClient, "get")
    .mockResolvedValue({ data: { results: [] } });
  const { result } = renderHook(() => useModelsTrainedOn(7, true), {
    wrapper,
  });

  await waitFor(() => expect(result.current.isSuccess).toBe(true));
  expect(get).toHaveBeenCalledWith("local-models/", {
    params: { runs__dataset: 7, published: "all", limit: 100 },
  });
});

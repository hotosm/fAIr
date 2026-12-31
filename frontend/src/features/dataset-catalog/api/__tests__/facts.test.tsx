import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { expect, it, vi } from "vitest";
import { useFileSize } from "@/features/dataset-catalog/api/catalog";
import { apiClient } from "@/services";

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient()}>
    {children}
  </QueryClientProvider>
);
it("reads the size of a file without downloading it", async () => {
  const head = vi
    .spyOn(apiClient, "head")
    .mockResolvedValue({ headers: { "content-length": "51579491" } });
  const { result } = renderHook(() => useFileSize("https://files/a.zip"), {
    wrapper,
  });

  await waitFor(() => expect(result.current.data).toBe(51_579_491));
  expect(head).toHaveBeenCalledWith("https://files/a.zip");
});

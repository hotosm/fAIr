import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { HuggingFaceBadge } from "@/features/dataset-catalog/components/catalog-badges";

const user = { is_staff: false };
vi.mock("@/app/providers/auth-provider", () => ({
  useAuth: () => ({ isAuthenticated: true, user }),
}));

const renderBadge = (status: number, isStaff: boolean) => {
  user.is_staff = isStaff;
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({ ok: status === 200, status })),
  );
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <HuggingFaceBadge url="https://huggingface.co/datasets/hotosm/trees" />
    </QueryClientProvider>,
  );
  return client;
};

const answered = async (client: QueryClient) => {
  await waitFor(() =>
    expect(client.getQueryCache().getAll()[0].state.status).not.toBe("pending"),
  );
  await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
};

afterEach(cleanup);

describe("HuggingFaceBadge", () => {
  it("marks a dataset with a public repository for everyone", async () => {
    renderBadge(200, false);
    expect(await screen.findByText("Hugging Face")).toBeInTheDocument();
  });

  it("marks a private repository for admins only", async () => {
    renderBadge(401, true);
    expect(
      await screen.findByText("Hugging Face (private)"),
    ).toBeInTheDocument();

    cleanup();
    await answered(renderBadge(401, false));
    expect(screen.queryByText(/Hugging Face/)).toBeNull();
  });

  it("claims nothing when Hugging Face can't answer", async () => {
    await answered(renderBadge(429, true));
    expect(screen.queryByText(/Hugging Face/)).toBeNull();
  });
});

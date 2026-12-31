import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TrainingDataset } from "@/features/try-fair/components/model-picker/model-card-extras";

const get = vi.hoisted(() => vi.fn());
vi.mock("@/services", async () => ({
  apiClient: { get },
  API_ENDPOINTS: (await import("@/services/api-routes")).API_ENDPOINTS,
}));

const link = {
  rel: "derived_from",
  href: "https://stac.example/collections/datasets/items/freetown-abc123",
  title: "Freetown buildings",
};
const zip = "https://api.example/artifacts/freetown-abc123/v1.zip";

const renderDataset = () =>
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <TrainingDataset link={link} load />
    </QueryClientProvider>,
  );

beforeEach(() => {
  get.mockReset();
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json({ assets: { download: { href: zip } } })),
  );
});

afterEach(cleanup);

describe("TrainingDataset", () => {
  it("links the archive when the API lists the dataset for the user", async () => {
    get.mockResolvedValue({
      data: { results: [{ id: 7, stac_id: "freetown-abc123" }] },
    });
    renderDataset();
    expect(
      await screen.findByRole("link", { name: "Freetown buildings" }),
    ).toHaveAttribute("href", zip);
  });

  it.each([
    ["the dataset is hidden from the user", []],
    ["only a similar id comes back", [{ id: 8, stac_id: "freetown-abc1234" }]],
  ])("shows the name without a link when %s", async (_, results) => {
    get.mockResolvedValue({ data: { results } });
    renderDataset();
    await expect(
      screen.findByRole("link", {}, { timeout: 300 }),
    ).rejects.toThrow();
    expect(screen.getByText("Freetown buildings")).toBeInTheDocument();
    expect(screen.queryByText("Download unavailable")).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
  });

  it("names the dataset by its STAC id so two builds of one name differ", async () => {
    get.mockResolvedValue({
      data: { results: [{ id: 7, stac_id: "freetown-abc123" }] },
    });
    render(
      <QueryClientProvider
        client={
          new QueryClient({ defaultOptions: { queries: { retry: false } } })
        }
      >
        <TrainingDataset link={link} datasetId="freetown-abc123" load />
      </QueryClientProvider>,
    );
    expect(
      await screen.findByRole("link", { name: "freetown-abc123" }),
    ).toHaveAttribute("href", zip);
  });

  it("says the download is unavailable when the access check fails", async () => {
    get.mockRejectedValue(new Error("502"));
    renderDataset();
    expect(await screen.findByText("Download unavailable")).toBeInTheDocument();
  });
});

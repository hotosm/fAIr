import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import { CatalogCard } from "@/features/dataset-catalog/components/catalog-card";
import type { CatalogEntry } from "@/features/dataset-catalog/types";

vi.mock("@/features/try-fair/hooks/use-base-models", () => ({
  useStacModelItem: () => ({}),
}));
vi.mock("@/features/dataset-catalog/components/entry-preview", () => ({
  EntryPreview: () => null,
}));
afterEach(cleanup);

const DATASET = {
  kind: "training",
  id: 42,
  title: "Kakuma solar panels",
  username: "mapper",
  count: 1471,
  tileCount: 2630,
  gsd: 0.3,
  starCount: 7,
} as CatalogEntry;
const renderCard = (entry: Partial<CatalogEntry>, advanced = true) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <CatalogCard entry={{ ...DATASET, ...entry }} advanced={advanced} />
    </QueryClientProvider>,
    {
      wrapper: MemoryRouter,
    },
  );

it("adds the figures, ID and stars only in Advanced mode", () => {
  renderCard({}, false);
  expect(screen.queryByText("#42")).toBeNull();
  expect(screen.queryByText("2,630 tiles · 30 cm")).toBeNull();
  cleanup();

  renderCard({});
  expect(screen.getByText("2,630 tiles · 30 cm")).toBeInTheDocument();
  expect(screen.getByText("#42")).toBeInTheDocument();
  expect(screen.getByText("7")).toBeInTheDocument();
});

it("does not repeat the tiles that stand in for a missing label count", () => {
  renderCard({ count: null });
  expect(screen.getByText("2,630")).toBeInTheDocument();
  expect(screen.getByText("30 cm")).toBeInTheDocument();
});

it("shows the zoom and model of a prediction, and no stars while private", () => {
  renderCard({
    kind: "predictions",
    tileCount: undefined,
    gsd: undefined,
    zoom: 18,
    modelTitle: "Detect trees",
    isPrivate: true,
  });
  expect(screen.getByText("Zoom 18 · Detect trees")).toBeInTheDocument();
  expect(screen.queryByText("7")).toBeNull();
});

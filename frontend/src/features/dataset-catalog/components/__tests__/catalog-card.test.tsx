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
  madeBy: "mapper",
  count: 1471,
  tileCount: 2630,
  gsd: 0.3,
  starCount: 7,
  createdAt: "2026-12-30T12:00:00Z",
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

it("adds the figures and stars only in Advanced mode", () => {
  renderCard({}, false);
  expect(screen.queryByText("2,630 tiles · 30 cm/px")).toBeNull();
  cleanup();

  renderCard({});
  expect(screen.getByText("2,630 tiles · 30 cm/px")).toBeInTheDocument();
  expect(screen.getByText("7")).toBeInTheDocument();
});

it("names a dataset by its title and shows its number in Basic mode too", () => {
  renderCard({}, false);
  expect(
    screen.getByRole("heading", { name: "Kakuma solar panels" }),
  ).toBeInTheDocument();
  expect(screen.getByText("#42")).toBeInTheDocument();
});

it("says who made the dataset", () => {
  renderCard({ madeBy: "UN Mappers" });
  expect(screen.getByTitle("UN Mappers")).toHaveTextContent("By: UN Mappers");
});

it("says when the dataset was made", () => {
  renderCard({}, false);
  expect(screen.getByText("30 Dec 2026")).toBeInTheDocument();
});

it("states the tiles of a dataset without a label count", () => {
  renderCard({ count: null });
  expect(screen.getByText("2,630 tiles · 30 cm/px")).toBeInTheDocument();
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
  expect(screen.getByText("Private")).toBeInTheDocument();
});

it("adds the tile size in pixels in Advanced mode", () => {
  renderCard({ tileShape: [256, 256] });
  expect(
    screen.getByText("2,630 tiles · 256 px · 30 cm/px"),
  ).toBeInTheDocument();
});

it.each([
  [true, 1],
  [false, 0],
])("draws a pin only on a pinned card (%s)", (isPinned, pins) => {
  renderCard({ isPinned });
  expect(screen.queryAllByRole("img", { name: "Pinned" })).toHaveLength(pins);
});

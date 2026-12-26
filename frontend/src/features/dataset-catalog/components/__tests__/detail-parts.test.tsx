import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it } from "vitest";
import {
  DetailHeader,
  FactList,
  KeyFacts,
} from "@/features/dataset-catalog/components/detail-parts";
import type { CatalogEntry } from "@/features/dataset-catalog/types";
import { LOADING } from "@/features/dataset-catalog/utils/files-and-facts";

afterEach(cleanup);

it.each([
  ["the key facts", KeyFacts],
  [
    "a box",
    ({ facts }: { facts: { label: string; value: string }[] }) => (
      <FactList title="Imagery" facts={facts} />
    ),
  ],
])("shows a skeleton for a value that loads in %s", (_, Facts) => {
  const { container, rerender } = render(
    <Facts facts={[{ label: "License", ...LOADING }]} />,
  );
  expect(container.querySelector(".animate-pulse")).toBeInTheDocument();

  rerender(<Facts facts={[{ label: "License", value: "CC BY 4.0" }]} />);
  expect(container.querySelector(".animate-pulse")).toBeNull();
  expect(screen.getByText("CC BY 4.0")).toBeInTheDocument();
});

it("heads the page with the number and title", () => {
  const entry = {
    kind: "training",
    id: 42,
    title: "Kakuma solar panels",
    username: "mapper",
    createdAt: "2026-12-26T00:00:00Z",
    hashtags: [],
  } as unknown as CatalogEntry;
  render(
    <QueryClientProvider client={new QueryClient()}>
      <DetailHeader entry={entry} advanced={false} />
    </QueryClientProvider>,
    { wrapper: MemoryRouter },
  );

  expect(
    screen.getByRole("heading", { name: "#42 Kakuma solar panels" }),
  ).toBeInTheDocument();
});

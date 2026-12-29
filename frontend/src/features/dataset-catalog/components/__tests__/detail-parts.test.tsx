import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it } from "vitest";
import {
  DetailHeader,
  FactList,
  HeaderTextLink,
  KeyFacts,
} from "@/features/dataset-catalog/components/detail-parts";
import type { CatalogEntry } from "@/features/dataset-catalog/types";
import { LOADING } from "@/features/dataset-catalog/utils/files-and-facts";
import { datasetLicense } from "@/features/dataset-catalog/utils/licenses";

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

it("heads the page with the number, title and pin", () => {
  const entry = {
    kind: "training",
    id: 42,
    title: "Kakuma solar panels",
    madeBy: "mapper",
    createdAt: "2026-12-26T00:00:00Z",
    hashtags: [],
    isPinned: true,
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
  expect(screen.getByRole("img", { name: "Pinned" })).toBeInTheDocument();
});

it("offers the QGIS file as a download link below the header actions", () => {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <DetailHeader
        entry={
          {
            kind: "training",
            id: 42,
            title: "Kakuma solar panels",
            madeBy: "mapper",
            createdAt: "2026-12-26T00:00:00Z",
            hashtags: [],
          } as unknown as CatalogEntry
        }
        advanced={false}
        action={<button type="button">Download</button>}
        links={
          <HeaderTextLink href="/files/layers.qlr">QGIS file</HeaderTextLink>
        }
      />
    </QueryClientProvider>,
    { wrapper: MemoryRouter },
  );
  const link = screen.getByRole("link", { name: "QGIS file" });
  expect(link).toHaveAttribute("href", "/files/layers.qlr");
  expect(link).toHaveAttribute("download");
  expect(
    screen
      .getByRole("button", { name: "Download" })
      .compareDocumentPosition(link) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
});

it("opens the license category to show each license", () => {
  render(
    <KeyFacts
      facts={[
        { label: "License", ...datasetLicense("ODbL-1.0", ["CC-BY-NC-4.0"]) },
      ]}
    />,
  );
  const imagery = screen.getByText("CC BY-NC 4.0");
  expect(imagery).not.toBeVisible();

  fireEvent.click(screen.getByText("Non-commercial"));
  expect(imagery).toBeVisible();
  expect(imagery).toHaveAttribute(
    "href",
    "https://creativecommons.org/licenses/by-nc/4.0/",
  );
});

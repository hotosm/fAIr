import { cleanup, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import { DatasetDetailPage } from "../datasets/dataset-detail";

vi.mock("@/app/providers/auth-provider", () => ({
  useAuth: () => ({ isAuthenticated: true, user: { osm_id: 2 } }),
}));
const params = vi.hoisted(() => ({ mappingMode: "basic" }));
vi.mock("@/features/try-fair/hooks/use-try-fair-params", () => ({
  useTryFairParams: () => params,
}));
const properties = vi.hoisted(() => ({
  version: "1",
  license: undefined as string | undefined,
  providers: undefined as { name: string; roles: string[] }[] | undefined,
}));
vi.mock("@/features/dataset-catalog/api/catalog", () => ({
  useDataset: () => ({
    data: {
      id: 7,
      stac_id: "ponds",
      title: "Ponds",
      visibility: "public",
      user: { osm_id: 1, username: "mapper" },
      created_at: "2026-12-01T00:00:00Z",
      imagery: { image: "https://tiles" },
      stac: {
        properties,
        assets: {},
        geometry: { type: "Point", coordinates: [85, 27] },
      },
    },
  }),
  useFileSize: () => ({}),
  useHuggingFaceRepo: () => undefined,
  useModelsTrainedOn: () => ({}),
  useSavedImagery: () => ({}),
  useValidation: () => ({}),
}));
const imagery = vi.hoisted(() => ({ isLoading: false }));
vi.mock("@/features/dataset-catalog/hooks/use-entry-imagery", () => ({
  LOADING_LICENSE: { label: "License", value: "Loading" },
  useEntryImagery: () => ({
    facts: [],
    credits: ["Imagery: Naxa, CC BY 4.0"],
    licenses: [],
    ...imagery,
  }),
}));
vi.mock(
  "@/features/user-profile/components/map-requests/map-request-result-map",
  () => ({ useResultFeatures: () => ({}) }),
);
vi.mock("@/features/dataset-catalog/components/detail-layout", () => ({
  DetailLayout: ({ side, boxes }: { side: ReactNode; boxes: ReactNode[] }) => (
    <>
      {side}
      {boxes}
    </>
  ),
  DetailMessage: () => null,
}));

afterEach(() => {
  cleanup();
  params.mappingMode = "basic";
  imagery.isLoading = false;
  properties.providers = undefined;
});

it.each([
  ["ODbL-1.0", "© OpenStreetMap contributors, ODbL 1.0"],
  ["CC-BY-4.0", "CC BY 4.0"],
  ["other", "Custom license"],
  [undefined, "Unspecified"],
])("cites %s labels as %s, with the imagery", (license, credit) => {
  properties.license = license;
  render(<DatasetDetailPage />, { wrapper: MemoryRouter });
  expect(screen.getByText(/^mapper \(2026\)/).textContent).toMatch(
    new RegExp(`\\nLabels: ${credit}\\nImagery: Naxa, CC BY 4.0$`),
  );
});

it("cites the licensor as the copyright holder of the labels", () => {
  properties.license = "CC-BY-4.0";
  properties.providers = [
    { name: "UN Mappers", roles: ["producer", "licensor"] },
    { name: "mapper", roles: ["processor"] },
  ];
  render(<DatasetDetailPage />, { wrapper: MemoryRouter });
  expect(screen.getByText(/^UN Mappers \(2026\)/).textContent).toContain(
    "\nLabels: © UN Mappers, CC BY 4.0\n",
  );
});

it("offers the citation to copy once the imagery license is known", () => {
  imagery.isLoading = true;
  const { rerender } = render(<DatasetDetailPage />, { wrapper: MemoryRouter });
  expect(screen.queryByRole("button", { name: "Copy citation" })).toBeNull();
  imagery.isLoading = false;
  rerender(<DatasetDetailPage />);
  expect(
    screen.getByRole("button", { name: "Copy citation" }),
  ).toBeInTheDocument();
});

it("names the account that registered a dataset made by someone else", () => {
  const { rerender } = render(<DatasetDetailPage />, { wrapper: MemoryRouter });
  expect(screen.queryByText("Registered by")).toBeNull();
  properties.providers = [{ name: "UN Mappers", roles: ["producer"] }];
  rerender(<DatasetDetailPage />);
  expect(screen.getByText("Registered by").nextSibling).toHaveTextContent(
    "mapper",
  );
});

it("shows Python in Advanced only", () => {
  const { rerender } = render(<DatasetDetailPage />, { wrapper: MemoryRouter });
  expect(screen.queryByText("Python")).toBeNull();
  params.mappingMode = "advanced";
  rerender(<DatasetDetailPage />);
  expect(screen.getByText("Python")).toBeInTheDocument();
});

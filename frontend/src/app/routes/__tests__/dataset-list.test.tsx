import { cleanup, render } from "@testing-library/react";
import { NuqsTestingAdapter } from "nuqs/adapters/testing";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { DatasetCatalogPage } from "../datasets/dataset-list";

const auth = vi.hoisted(() => ({
  isAuthenticated: true,
  user: { osm_id: 7 },
}));
const useCatalogPage = vi.hoisted(() => vi.fn(() => ({ isPending: true })));
vi.mock("@/app/providers/auth-provider", () => ({ useAuth: () => auth }));
vi.mock("@/features/dataset-catalog/api/catalog", async (original) => ({
  ...(await original<object>()),
  useCatalogPage,
  useMapPoints: () => ({}),
}));
vi.mock("@/features/dataset-catalog/components/catalog-toolbar", () => ({
  CatalogToolbar: () => null,
}));
vi.mock("@/features/try-fair/hooks/use-try-fair-params", () => ({
  useTryFairParams: () => ({ mappingMode: "basic" }),
}));
beforeEach(() => useCatalogPage.mockClear());
afterEach(cleanup);

it.each([
  ["all", true, {}],
  ["pinned", true, { is_pinned: true }],
  ["mine", true, { user: 7 }],
  ["public", true, { visibility: "public" }],
  ["private", true, { visibility: "private", listed: false }],
  ["pinned", false, { is_pinned: true }],
  ["mine", false, {}],
  ["private", false, {}],
])("?owner=%s, signed in %s, asks for %o", (owner, signedIn, ownerFilter) => {
  auth.isAuthenticated = signedIn;
  render(
    <NuqsTestingAdapter searchParams={{ owner }}>
      <DatasetCatalogPage kind="training" />
    </NuqsTestingAdapter>,
    { wrapper: MemoryRouter },
  );
  expect(useCatalogPage).toHaveBeenLastCalledWith(
    "training",
    expect.objectContaining({ ownerFilter }),
  );
});

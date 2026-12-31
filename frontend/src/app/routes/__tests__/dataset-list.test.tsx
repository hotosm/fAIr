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
  ["all", "all", true, {}],
  ["pinned", "all", true, { is_pinned: true }],
  ["mine", "all", true, { user: 7 }],
  ["all", "public", true, { visibility: "public" }],
  ["all", "private", true, { visibility: "private", listed: false }],
  ["mine", "private", true, { user: 7, visibility: "private", listed: false }],
  ["pinned", "all", false, { is_pinned: true }],
  ["mine", "all", false, {}],
  ["all", "private", false, {}],
])(
  "?owner=%s&visibility=%s, signed in %s, asks for %o",
  (owner, visibility, signedIn, ownerFilter) => {
    auth.isAuthenticated = signedIn;
    render(
      <NuqsTestingAdapter searchParams={{ owner, visibility }}>
        <DatasetCatalogPage kind="training" />
      </NuqsTestingAdapter>,
      { wrapper: MemoryRouter },
    );
    expect(useCatalogPage).toHaveBeenLastCalledWith(
      "training",
      expect.objectContaining({ ownerFilter }),
    );
  },
);

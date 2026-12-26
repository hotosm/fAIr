import { cleanup, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { PredictionDatasetPage } from "../datasets/prediction-detail";

const auth = vi.hoisted(() => ({
  isAuthenticated: true,
  user: { osm_id: 1, is_staff: false },
}));
vi.mock("@/app/providers/auth-provider", () => ({ useAuth: () => auth }));
const prediction = vi.hoisted(() => ({ visibility: "public" }));
const result = vi.hoisted(() => ({
  current: {} as { isLoading?: boolean; data?: object },
}));
const model = vi.hoisted(() => ({
  properties: {
    "mlm:output": [
      {
        variables: ["damage"],
        "classification:classes": [
          { value: 3, name: "Destroyed", color_hint: "E53935" },
        ],
      },
    ],
    "cube:variables": { damage: { values: [3] } },
  },
}));
const modelQuery = vi.hoisted(() => ({
  current: {} as { isLoading?: boolean; data?: object },
}));
vi.mock("@/features/dataset-catalog/api/catalog", () => ({
  usePublishedPrediction: () => ({
    data: {
      id: 21,
      stac_id: "prediction-21",
      visibility: prediction.visibility,
      results_ready: true,
      user: { osm_id: 1, username: "mapper" },
      created_at: "2026-12-01T00:00:00Z",
      hashtags: [],
    },
  }),
  usePublishedItem: () => ({}),
  useValidation: () => ({}),
  usePin: () => ({}),
}));
vi.mock("@/features/dataset-catalog/hooks/use-entry-imagery", () => ({
  LOADING_LICENSE: { label: "License", value: "Loading" },
  useEntryImagery: () => ({ facts: [], credits: [], licenses: [] }),
}));
vi.mock("@/features/try-fair/hooks/use-base-models", () => ({
  useStacModelItem: () => modelQuery.current,
}));
vi.mock("@/features/try-fair/hooks/use-try-fair-params", () => ({
  useTryFairParams: () => ({ mappingMode: "basic" }),
}));
vi.mock(
  "@/features/user-profile/components/map-requests/map-request-result-map",
  () => ({ useResultFeatures: () => result.current }),
);
vi.mock(
  "@/features/user-profile/components/map-requests/result-tiles",
  async (importOriginal) => ({
    ...(await importOriginal<object>()),
    useResultTileFields: () => ({ data: undefined }),
  }),
);
vi.mock("@/features/dataset-catalog/components/detail-layout", () => ({
  DetailLayout: ({
    actions,
    side,
    factRows,
  }: {
    actions: ReactNode;
    side: ReactNode;
    factRows: { label: string; value: string }[][];
  }) => (
    <>
      {actions}
      {side}
      {factRows.flat().map(({ label, value }) => (
        <p key={label}>{`${label}: ${value}`}</p>
      ))}
    </>
  ),
  DetailMessage: () => null,
}));
beforeEach(() => {
  modelQuery.current = { data: model };
});
afterEach(() => {
  cleanup();
  prediction.visibility = "public";
  result.current = {};
});

it.each([
  ["the owner", true, 1, false, true, false],
  ["an admin", true, 2, true, true, true],
  ["another user", true, 2, false, false, false],
  ["a signed-out visitor", false, 1, true, false, false],
])(
  "shows %s the map request and Admin menu they may use: signed in %s, user %s, admin %s, map request %s, Admin menu %s",
  (_, signedIn, osmId, isStaff, shown, adminShown) => {
    auth.isAuthenticated = signedIn;
    auth.user = { osm_id: osmId, is_staff: isStaff };
    render(<PredictionDatasetPage />, { wrapper: MemoryRouter });
    expect(screen.getByText("QGIS file")).toBeInTheDocument();
    expect(
      screen.queryAllByRole("link", { name: "View map request" }),
    ).toHaveLength(shown ? 1 : 0);
    expect(screen.queryAllByRole("button", { name: "Admin" })).toHaveLength(
      adminShown ? 1 : 0,
    );
  },
);

it("has no Admin menu while the prediction is private", () => {
  auth.isAuthenticated = true;
  auth.user = { osm_id: 2, is_staff: true };
  prediction.visibility = "private";
  render(<PredictionDatasetPage />, { wrapper: MemoryRouter });
  expect(screen.getByText("Download")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Admin" })).toBeNull();
});

it("keeps the place of the classes while the features load", () => {
  result.current = { isLoading: true };
  const { container, rerender } = render(<PredictionDatasetPage />, {
    wrapper: MemoryRouter,
  });
  expect(container.querySelector(".animate-pulse")).toBeInTheDocument();
  expect(screen.queryByText("Classes")).toBeNull();

  result.current = {
    isLoading: false,
    data: { features: [{ type: "Feature", properties: { damage: 3 } }] },
  };
  rerender(<PredictionDatasetPage />);
  expect(container.querySelector(".animate-pulse")).toBeNull();
  expect(screen.getByText("Classes")).toBeInTheDocument();
});

it("waits for the model before it states the license and accuracy", () => {
  modelQuery.current = { isLoading: true };
  const { rerender } = render(<PredictionDatasetPage />, {
    wrapper: MemoryRouter,
  });
  expect(screen.getByText("License: Loading")).toBeInTheDocument();
  expect(screen.getByText("Model accuracy: Loading")).toBeInTheDocument();

  modelQuery.current = { data: model };
  rerender(<PredictionDatasetPage />);
  expect(screen.getByText("Model accuracy: Not reported")).toBeInTheDocument();
});

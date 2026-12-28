import { cleanup, fireEvent, render, screen } from "@testing-library/react";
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
    title: "Building damage",
    license: "MIT",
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
const itemQuery = vi.hoisted(() => ({
  current: {} as { isLoading?: boolean; data?: object },
}));
const imageryQuery = vi.hoisted(() => ({
  current: {} as { isLoading?: boolean },
}));
const params = vi.hoisted(() => ({ mappingMode: "basic" }));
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
      submitted_at: "2026-12-01T00:00:00Z",
      hashtags: [],
    },
  }),
  usePublishedItem: () => itemQuery.current,
  useValidation: () => ({}),
  usePin: () => ({}),
}));
vi.mock("@/features/dataset-catalog/hooks/use-entry-imagery", () => ({
  LOADING_LICENSE: { label: "License", value: "Loading" },
  useEntryImagery: () => ({
    facts: [],
    credits: ["Imagery: Naxa, CC BY 4.0"],
    licenses: [],
    ...imageryQuery.current,
  }),
}));
vi.mock("@/features/try-fair/hooks/use-base-models", () => ({
  useStacModelItem: () => modelQuery.current,
}));
vi.mock("@/features/try-fair/hooks/use-try-fair-params", () => ({
  useTryFairParams: () => params,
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
vi.mock("@/features/dataset-catalog/components/publish-box", () => ({
  PublishDialog: ({ isOpened }: { isOpened: boolean }) =>
    isOpened ? <div role="dialog">publish form</div> : null,
  PublishIcon: () => null,
}));
vi.mock("@/features/dataset-catalog/components/detail-layout", () => ({
  DetailLayout: ({
    actions,
    links,
    side,
    boxes,
    factRows,
  }: {
    actions: ReactNode;
    links?: ReactNode;
    side: ReactNode;
    boxes: ReactNode[];
    factRows: { label: string; value: string }[][];
  }) => (
    <>
      {actions}
      {links}
      {side}
      {boxes}
      {factRows.flat().map(({ label, value }) => (
        <p key={label}>{`${label}: ${value}`}</p>
      ))}
    </>
  ),
  DetailMessage: () => null,
}));
beforeEach(() => {
  modelQuery.current = { data: model };
  itemQuery.current = {
    data: { license: "CC-BY-4.0", links: [], assets: {} },
  };
  imageryQuery.current = {};
});
afterEach(() => {
  cleanup();
  prediction.visibility = "public";
  params.mappingMode = "basic";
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

it("puts the licenses of the result, imagery and model in the citation", () => {
  render(<PredictionDatasetPage />, { wrapper: MemoryRouter });
  expect(screen.getByText(/^mapper \(2026\)/).textContent).toMatch(
    /\nResult: CC BY 4\.0\nImagery: Naxa, CC BY 4\.0\nModel: Building damage, MIT$/,
  );
});

it.each([
  ["model", modelQuery],
  ["features", result],
  ["result license", itemQuery],
  ["imagery", imageryQuery],
])("offers the citation to copy once the %s loaded", (_, query) => {
  const loaded = query.current;
  query.current = { isLoading: true };
  const { rerender } = render(<PredictionDatasetPage />, {
    wrapper: MemoryRouter,
  });
  expect(screen.queryByRole("button", { name: "Copy citation" })).toBeNull();
  query.current = loaded;
  rerender(<PredictionDatasetPage />);
  expect(
    screen.getByRole("button", { name: "Copy citation" }),
  ).toBeInTheDocument();
});

it("cites a private prediction without a result license", () => {
  prediction.visibility = "private";
  render(<PredictionDatasetPage />, { wrapper: MemoryRouter });
  expect(screen.getByText(/^mapper \(2026\)/).textContent).toMatch(
    /\/21\nImagery: Naxa, CC BY 4\.0\nModel: Building damage, MIT$/,
  );
});

it("shows Python in Advanced only", () => {
  auth.isAuthenticated = true;
  const { rerender } = render(<PredictionDatasetPage />, {
    wrapper: MemoryRouter,
  });
  expect(screen.queryByText("Python")).toBeNull();
  params.mappingMode = "advanced";
  rerender(<PredictionDatasetPage />);
  expect(screen.getByText("Python")).toBeInTheDocument();
});

it("offers Publish to the owner in Advanced only", () => {
  auth.isAuthenticated = true;
  auth.user = { osm_id: 1, is_staff: false };
  prediction.visibility = "private";
  const { rerender } = render(<PredictionDatasetPage />, {
    wrapper: MemoryRouter,
  });
  expect(screen.queryByRole("button", { name: "Publish" })).toBeNull();
  params.mappingMode = "advanced";
  rerender(<PredictionDatasetPage />);
  fireEvent.click(screen.getByRole("button", { name: "Publish" }));
  expect(screen.getByRole("dialog")).toHaveTextContent("publish form");
});

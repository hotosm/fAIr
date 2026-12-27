import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { UserProfileOfflinePredictionsPage } from "@/app/routes/profile/offline-predictions";

const predictions = vi.hoisted(() => ({
  data: { count: 0, results: [] as unknown[], hasNext: false, hasPrev: false },
  query: { q: "" } as Record<string, string>,
}));

vi.mock("@/app/providers/auth-provider", () => ({
  useAuth: () => ({ user: { osm_id: 1 } }),
}));
vi.mock("@/features/user-profile/hooks/use-predictions", () => ({
  useOfflinePredictionsQueryParams: () => ({
    data: predictions.data,
    isError: false,
    isPending: false,
    isPlaceholderData: false,
    query: predictions.query,
    updateQuery: vi.fn(),
  }),
}));
vi.mock(
  "@/features/user-profile/components/map-requests/map-requests-header",
  () => ({ MapRequestsHeader: () => null }),
);
vi.mock(
  "@/features/user-profile/components/map-requests/map-requests-filters",
  () => ({ MapRequestsFilters: () => null }),
);
vi.mock(
  "@/features/user-profile/components/map-requests/map-requests-toolbar",
  () => ({ MapRequestsToolbar: () => null }),
);
vi.mock(
  "@/features/user-profile/components/overview/map-requests-table",
  () => ({ MapRequestsTable: () => <p>Requests table</p> }),
);

const renderPage = () =>
  render(
    <MemoryRouter>
      <UserProfileOfflinePredictionsPage />
    </MemoryRouter>,
  );

afterEach(() => {
  cleanup();
  predictions.data.count = 0;
  predictions.query = { q: "" };
});

describe("Map Requests empty state", () => {
  it("says where map requests come from and links to Start Mapping", () => {
    renderPage();
    expect(
      screen.getByText("You haven't made a map request yet."),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "To map a larger area, select Request larger area on Start Mapping.",
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Go to Start Mapping" }),
    ).toHaveAttribute("href", "/try-fair");
    expect(screen.queryByText("Requests table")).not.toBeInTheDocument();
  });

  it("keeps the list when a search finds nothing", () => {
    predictions.query.q = "freetown";
    renderPage();
    expect(
      screen.queryByText("You haven't made a map request yet."),
    ).not.toBeInTheDocument();
    expect(screen.getByText("Requests table")).toBeInTheDocument();
  });

  it.each([
    ["category", "buildings"],
    ["visibility", "private"],
  ])("keeps the list when the %s filter finds nothing", (key, value) => {
    predictions.query = { q: "", [key]: value };
    renderPage();
    expect(screen.getByText("Requests table")).toBeInTheDocument();
    expect(
      screen.queryByText("You haven't made a map request yet."),
    ).toBeNull();
  });

  it("keeps the list when there are requests", () => {
    predictions.data.count = 2;
    renderPage();
    expect(
      screen.queryByText("You haven't made a map request yet."),
    ).not.toBeInTheDocument();
    expect(screen.getByText("Requests table")).toBeInTheDocument();
  });
});

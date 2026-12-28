import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MapRequestsFilters } from "@/features/user-profile/components/map-requests/map-requests-filters";
import { MapRequestsToolbar } from "@/features/user-profile/components/map-requests/map-requests-toolbar";

vi.mock("@/features/try-fair/api/features-to-map", () => ({
  useGetFeaturesToMap: () => ({
    data: {
      results: [
        { slug: "buildings", label: "Buildings" },
        { slug: "solar-panels", label: "Solar Panels" },
      ],
    },
  }),
}));

afterEach(cleanup);

describe("MapRequestsFilters", () => {
  it("lists the categories the API returns after All", () => {
    render(<MapRequestsFilters query={{}} updateQuery={vi.fn()} />);
    expect(screen.getByRole("button", { name: "Category: All" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Solar Panels" })).toBeVisible();
  });

  it.each([
    ["Solar Panels", { category: "solar-panels", offset: 0 }],
    ["Private", { visibility: "private", offset: 0 }],
  ])("asks for %s from the first page", (choice, expected) => {
    const updateQuery = vi.fn();
    render(<MapRequestsFilters query={{}} updateQuery={updateQuery} />);
    fireEvent.click(screen.getByRole("button", { name: choice }));
    expect(updateQuery).toHaveBeenCalledWith(expected);
  });

  it("clears the category when All is chosen again", () => {
    const updateQuery = vi.fn();
    render(
      <MapRequestsFilters
        query={{ category: "buildings" }}
        updateQuery={updateQuery}
      />,
    );
    expect(
      screen.getByRole("button", { name: "Category: Buildings" }),
    ).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "All" }));
    expect(updateQuery).toHaveBeenCalledWith({ category: "", offset: 0 });
  });
});

describe("MapRequestsToolbar sort", () => {
  const renderToolbar = (ordering: string, updateQuery = vi.fn()) =>
    render(
      <MapRequestsToolbar
        count={3}
        query={{ orderBy: ordering }}
        updateQuery={updateQuery}
        hasNextPage={false}
        hasPrevPage={false}
      />,
    );

  it.each([
    ["-submitted_at", "Newest"],
    ["submitted_at", "Oldest"],
    ["-created_at", "Newest"],
    ["created_at", "Newest"],
  ])("shows ?orderBy=%s as %s", (ordering, label) => {
    renderToolbar(ordering);
    expect(
      screen.getByRole("button", { name: `Sort: ${label}` }),
    ).toBeVisible();
  });

  it("sorts oldest first by submission time", () => {
    const updateQuery = vi.fn();
    renderToolbar("-submitted_at", updateQuery);
    fireEvent.click(screen.getByRole("button", { name: "Oldest" }));
    expect(updateQuery).toHaveBeenCalledWith({
      orderBy: "submitted_at",
      offset: 0,
    });
  });
});

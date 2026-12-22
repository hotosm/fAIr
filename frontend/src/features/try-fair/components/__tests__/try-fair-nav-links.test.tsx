import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { StartMappingNavlinks } from "@/features/try-fair/components/try-fair-nav-links";

const actions = vi.hoisted(() => ({
  isAuthenticated: true,
  hasPredictions: false,
  downloadResults: () => {},
  mapLargeArea: () => {},
  share: () => {},
}));
vi.mock("@/features/try-fair/hooks/use-try-fair-actions", () => ({
  useTryFairActions: () => actions,
}));

describe("StartMappingNavlinks", () => {
  afterEach(() => {
    cleanup();
    actions.isAuthenticated = true;
  });

  it("names the icon-only Share button", () => {
    render(<StartMappingNavlinks />);
    expect(screen.getByRole("button", { name: "Share" })).toBeInTheDocument();
  });

  it("asks signed-out visitors to sign in for a larger area", () => {
    actions.isAuthenticated = false;
    render(<StartMappingNavlinks />);
    expect(screen.getByRole("button", { name: "Sign in" })).toBeInTheDocument();
    expect(
      screen.getByText("Sign in to request a larger area"),
    ).toBeInTheDocument();
  });

  it("says how large an area a signed-in user can request", () => {
    render(<StartMappingNavlinks />);
    expect(
      screen.getByText("Map an area up to 5,000 km² in the background."),
    ).toBeInTheDocument();
  });

  it("says how to get results to download before there are any", () => {
    render(<StartMappingNavlinks />);
    expect(
      screen.getByRole("button", { name: "Download results" }),
    ).toBeDisabled();
    expect(
      screen.getByText("Select Map first to get results."),
    ).toBeInTheDocument();
  });

  it("leaves changing the imagery to the sidebar's imagery row", () => {
    render(<StartMappingNavlinks />);
    expect(
      screen.queryByRole("button", { name: "Change imagery" }),
    ).not.toBeInTheDocument();
  });
});

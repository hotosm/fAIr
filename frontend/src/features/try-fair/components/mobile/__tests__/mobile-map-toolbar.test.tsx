import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MobileMapToolbar } from "@/features/try-fair/components/mobile/mobile-map-toolbar";

const actions = vi.hoisted(() => ({
  isAuthenticated: true,
  hasPredictions: false,
  showPredictionHistory: false,
  downloadResults: vi.fn(),
  mapLargeArea: vi.fn(),
  share: vi.fn(),
  togglePredictionHistory: vi.fn(),
}));
vi.mock("@/features/try-fair/hooks/use-try-fair-actions", () => ({
  useTryFairActions: () => actions,
}));
vi.mock("@/features/try-fair/components/mapping-mode", () => ({
  default: () => <div>Mode switch</div>,
}));

beforeEach(() => {
  vi.clearAllMocks();
  actions.isAuthenticated = true;
  actions.hasPredictions = false;
});

afterEach(cleanup);

describe("MobileMapToolbar", () => {
  it("shows the mode switch and the Menu chip", () => {
    render(<MobileMapToolbar />);
    expect(screen.getByText("Mode switch")).toBeInTheDocument();
    expect(screen.getByText("Menu")).toBeInTheDocument();
  });

  it.each([
    ["Request larger area", "mapLargeArea"],
    ["Share", "share"],
    ["Recent runs", "togglePredictionHistory"],
  ] as const)("runs %s from the menu", (label, action) => {
    render(<MobileMapToolbar />);
    fireEvent.click(screen.getByRole("button", { name: label }));
    expect(actions[action]).toHaveBeenCalledOnce();
  });

  it("offers Log in in place of Request larger area when signed out", () => {
    actions.isAuthenticated = false;
    render(<MobileMapToolbar />);
    expect(
      screen.queryByRole("button", { name: "Request larger area" }),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Log in" }));
    expect(actions.mapLargeArea).toHaveBeenCalledOnce();
  });

  it("leaves changing the imagery to the sidebar's imagery row", () => {
    render(<MobileMapToolbar />);
    expect(
      screen.queryByRole("button", { name: "Change imagery" }),
    ).not.toBeInTheDocument();
  });

  it("only allows downloading once there are results", () => {
    const { rerender } = render(<MobileMapToolbar />);
    expect(
      screen.getByRole("button", { name: "Download results" }),
    ).toBeDisabled();

    actions.hasPredictions = true;
    rerender(<MobileMapToolbar />);
    fireEvent.click(screen.getByRole("button", { name: "Download results" }));
    expect(actions.downloadResults).toHaveBeenCalledOnce();
  });
});

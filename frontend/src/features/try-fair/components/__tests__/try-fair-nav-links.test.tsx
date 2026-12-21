import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { APP_TOUR_IDS } from "@/constants/site-tour";
import { StartMappingNavlinks } from "@/features/try-fair/components/try-fair-nav-links";

vi.mock("@/features/try-fair/hooks/use-try-fair-actions", () => ({
  useTryFairActions: () => ({
    isAuthenticated: true,
    hasPredictions: false,
    downloadResults: vi.fn(),
    mapLargeArea: vi.fn(),
    share: vi.fn(),
  }),
}));

describe("StartMappingNavlinks", () => {
  afterEach(cleanup);

  it("names the icon-only Share button", () => {
    render(<StartMappingNavlinks />);
    expect(screen.getByRole("button", { name: "Share" })).toBeInTheDocument();
  });

  it("is where the guided tour shows the download step", () => {
    render(<StartMappingNavlinks />);
    expect(
      screen.getByRole("button", { name: "Download results" }),
    ).toHaveAttribute("id", APP_TOUR_IDS.TRY_FAIR_DOWNLOAD_PREDICTIONS_BUTTON);
  });

  it("leaves changing the imagery to the sidebar's imagery row", () => {
    render(<StartMappingNavlinks />);
    expect(
      screen.queryByRole("button", { name: "Change imagery" }),
    ).not.toBeInTheDocument();
  });
});

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { StartMappingNavlinks } from "@/features/try-fair/components/try-fair-nav-links";

vi.mock("@/features/try-fair/hooks/use-try-fair-actions", () => ({
  useTryFairActions: () => ({
    isAuthenticated: true,
    hasPredictions: false,
    downloadResults: vi.fn(),
    mapLargeArea: vi.fn(),
    changeImagery: vi.fn(),
    share: vi.fn(),
  }),
}));

const params = vi.hoisted(() => ({ mappingMode: "basic" }));
vi.mock("@/features/try-fair/hooks/use-try-fair-params", () => ({
  useTryFairParams: () => params,
}));

describe("StartMappingNavlinks", () => {
  afterEach(cleanup);

  it("names the icon-only Share button", () => {
    render(<StartMappingNavlinks />);
    expect(screen.getByRole("button", { name: "Share" })).toBeInTheDocument();
  });

  it("leaves Change imagery to the Model input row in Advanced", () => {
    render(<StartMappingNavlinks />);
    expect(
      screen.getByRole("button", { name: "Change imagery" }),
    ).toBeInTheDocument();
    cleanup();

    params.mappingMode = "advanced";
    render(<StartMappingNavlinks />);
    expect(
      screen.queryByRole("button", { name: "Change imagery" }),
    ).not.toBeInTheDocument();
    params.mappingMode = "basic";
  });
});

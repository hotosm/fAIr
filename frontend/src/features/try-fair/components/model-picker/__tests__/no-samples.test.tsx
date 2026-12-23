import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ModelPickerContent } from "@/features/try-fair/components/model-picker-modal";

vi.mock("@/app/providers/auth-provider", () => ({
  useAuth: () => ({ isAuthenticated: false }),
}));
vi.mock("@/features/try-fair/hooks/use-try-fair-params", () => ({
  useTryFairParams: () => ({
    setChooseLocation: vi.fn(),
    mode: "model",
    mappingMode: "basic",
  }),
}));
vi.mock("@/features/try-fair/hooks/use-imagery-country", () => ({
  useImageryCountry: () => null,
}));
vi.mock("@/features/try-fair/api/features-to-map", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useGetAPIBaseModelById: () => ({ isPending: false, data: undefined }),
  useGetAPILocalModelById: () => ({ isPending: false, data: undefined }),
  useGetFeaturesToMap: () => ({ data: { results: [] } }),
  usePinnedModelStats: () => ({ data: undefined }),
}));

afterEach(cleanup);

describe("Try samples with no samples", () => {
  it("keeps the message and offers to set up your own", () => {
    render(
      <ModelPickerContent
        selectedModel={null}
        onSelect={vi.fn()}
        models={[]}
        onClearRecentImageries={vi.fn()}
      />,
    );
    expect(screen.getByText("Samples are unavailable")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Set up your own" }));
    expect(screen.getByText("Feature to map")).toBeInTheDocument();
  });

  it("puts How it works in the dialog's header-actions slot", () => {
    render(
      <ModelPickerContent
        selectedModel={null}
        onSelect={vi.fn()}
        models={[]}
        onClearRecentImageries={vi.fn()}
      />,
    );
    expect(
      screen
        .getByRole("button", { name: "How it works" })
        .closest('[slot="header-actions"]'),
    ).not.toBeNull();
  });
});

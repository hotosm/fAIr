import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { BaseModelStacItem } from "@/features/try-fair/api/stac";
import { ModelPickerContent } from "@/features/try-fair/components/model-picker-modal";

vi.mock("@/features/try-fair/hooks/use-try-fair-params", () => ({
  useTryFairParams: () => ({ mode: "demo", setChooseLocation: vi.fn() }),
}));
vi.mock("@/features/try-fair/hooks/use-imagery-country", () => ({
  useImageryCountry: () => null,
}));
vi.mock("@/features/try-fair/api/features-to-map", () => ({
  useGetFeaturesToMap: () => ({ data: { results: [] } }),
}));

afterEach(cleanup);

const sample = (
  id: string,
  keywords: string[],
  category?: string,
): BaseModelStacItem =>
  ({
    id,
    properties: {
      title: id,
      "mlm:name": id,
      keywords,
      providers: [],
      ...(category ? { "fair:category": category } : {}),
    },
  }) as unknown as BaseModelStacItem;

describe("sample card badge", () => {
  it("shows the model's category, not its first keyword", () => {
    render(
      <ModelPickerContent
        selectedModel={null}
        onSelect={vi.fn()}
        models={[sample("nepal-flood", ["nepal", "flood"], "building-damage")]}
        onClearRecentImageries={vi.fn()}
      />,
    );
    expect(screen.getByText("Building damage")).toBeInTheDocument();
    expect(screen.queryByText("Nepal")).not.toBeInTheDocument();
  });

  it("falls back to the first keyword when the model has no category", () => {
    render(
      <ModelPickerContent
        selectedModel={null}
        onSelect={vi.fn()}
        models={[sample("local-trees", ["tree", "object-detection"])]}
        onClearRecentImageries={vi.fn()}
      />,
    );
    expect(screen.getByText("Tree")).toBeInTheDocument();
  });
});

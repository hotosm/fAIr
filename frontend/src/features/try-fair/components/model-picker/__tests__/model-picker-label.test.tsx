import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { BaseModelStacItem } from "@/features/try-fair/api/stac";
import { ModelPicker } from "@/features/try-fair/components/model-picker-modal";

vi.mock("@/features/try-fair/hooks/use-try-fair-params", () => ({
  useTryFairParams: () => ({ feature: "trees" }),
}));

afterEach(cleanup);

const localModel = {
  id: "local-trees",
  properties: { title: "Local trees" },
} as BaseModelStacItem;

describe("model picker label", () => {
  it("names a local model's feature from the page when its STAC item has no category", () => {
    render(
      <ModelPicker
        selectedModel={localModel}
        onSelect={vi.fn()}
        models={[localModel]}
      />,
    );
    expect(screen.getByText("Trees")).toBeInTheDocument();
    expect(screen.queryByText("Building")).not.toBeInTheDocument();
  });
});

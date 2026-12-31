import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ModelDetailsDialog } from "@/features/try-fair/components/model-picker/model-details-dialog";
import type { APIBaseModelItem } from "@/features/try-fair/types/data-types";

vi.mock("@/components/ui/dialog", () => ({
  Dialog: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));

afterEach(cleanup);

const modelWith = (preview?: object) =>
  ({
    stac_item_id: "trishuli-damage",
    name: "Trishuli damage",
    category: "buildings",
    is_pinned: false,
    visibility: "public",
    star_count: 0,
    stac: {
      id: "trishuli-damage",
      links: [],
      assets: {},
      properties: {
        title: "Trishuli damage",
        keywords: [],
        ...(preview && { "fair:preview": preview }),
      },
    },
  }) as unknown as APIBaseModelItem;

const renderDialog = (model: APIBaseModelItem) => {
  const onViewSample = vi.fn();
  render(
    <ModelDetailsDialog
      model={model}
      source="local"
      isSelected={false}
      onClose={vi.fn()}
      onUseModel={vi.fn()}
      onViewSample={onViewSample}
    />,
  );
  return onViewSample;
};

describe("model details sample area", () => {
  it("opens the model's sample area", () => {
    const model = modelWith({
      center: [85.15, 27.93],
      zoom: { recommended: 18 },
      imagery: { url: "https://tiles.example/{z}/{x}/{y}" },
      place: { name: "Trishuli", country: "Nepal" },
    });
    const onViewSample = renderDialog(model);
    const viewSample = screen.getByRole("button", { name: "View sample" });
    expect(viewSample).toHaveAttribute("title", "Trishuli, Nepal");
    fireEvent.click(viewSample);
    expect(onViewSample).toHaveBeenCalledWith(model);
  });

  it("leaves out the place hint when the sample lacks a place name", () => {
    renderDialog(
      modelWith({
        center: [85.15, 27.93],
        zoom: { recommended: 18 },
        imagery: { url: "https://tiles.example/{z}/{x}/{y}" },
      }),
    );
    expect(
      screen.getByRole("button", { name: "View sample" }),
    ).not.toHaveAttribute("title");
  });

  it("leaves the sample area out when the model lacks one", () => {
    renderDialog(modelWith());
    expect(
      screen.queryByRole("button", { name: "View sample" }),
    ).not.toBeInTheDocument();
  });
});

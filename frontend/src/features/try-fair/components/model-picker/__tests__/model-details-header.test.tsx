import { cleanup, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ModelDetailsDialog } from "@/features/try-fair/components/model-picker/model-details-dialog";
import type { APIBaseModelItem } from "@/features/try-fair/types/data-types";

vi.mock("@/components/ui/dialog", () => ({
  Dialog: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));

afterEach(cleanup);

const model = {
  stac_item_id: "chesapeake-rsc-v2",
  name: "Chesapeake roads",
  category: "roads",
  is_pinned: false,
  visibility: "public",
  star_count: 0,
  stac: {
    id: "chesapeake-rsc-v2",
    links: [],
    properties: {
      title: "Chesapeake roads",
      description: "Road centerlines from aerial imagery.",
      keywords: [],
      "mlm:architecture": "U-Net",
      license: "Apache-2.0",
    },
  },
} as unknown as APIBaseModelItem;

describe("model details header", () => {
  it("shows architecture and license before the description", () => {
    render(
      <ModelDetailsDialog
        model={model}
        source="base"
        isSelected={false}
        onClose={vi.fn()}
        onUseModel={vi.fn()}
      />,
    );
    const description = screen.getByText(
      "Road centerlines from aerial imagery.",
    );
    for (const value of ["U-Net", "Apache-2.0"]) {
      const fact = screen.getByText(value);
      expect(
        fact.compareDocumentPosition(description) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    }
  });

  it("leaves out the header facts when the model has neither", () => {
    const bare = {
      ...model,
      stac: {
        ...model.stac,
        properties: {
          ...model.stac.properties,
          "mlm:architecture": undefined,
          license: undefined,
        },
      },
    } as unknown as APIBaseModelItem;
    const { container } = render(
      <ModelDetailsDialog
        model={bare}
        source="base"
        isSelected={false}
        onClose={vi.fn()}
        onUseModel={vi.fn()}
      />,
    );
    const emptyLists = [...container.querySelectorAll("dl")].filter(
      (list) => list.children.length === 0,
    );
    expect(emptyLists).toHaveLength(0);
  });

  it("marks a pinned, private and archived model", () => {
    render(
      <ModelDetailsDialog
        model={{
          ...model,
          is_pinned: true,
          visibility: "private",
          status: "archived",
        }}
        source="base"
        isSelected={false}
        onClose={vi.fn()}
        onUseModel={vi.fn()}
      />,
    );
    expect(screen.getByRole("img", { name: "Pinned" })).toBeInTheDocument();
    expect(screen.getByText("Private")).toBeInTheDocument();
    expect(screen.getByText("Archived")).toBeInTheDocument();
  });

  it("leaves out the use action when the model can't be used", () => {
    render(
      <ModelDetailsDialog
        model={model}
        source="base"
        isSelected={false}
        onClose={vi.fn()}
      />,
    );
    expect(screen.queryByRole("button", { name: "Use this model" })).toBeNull();
  });
});

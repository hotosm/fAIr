import { cleanup, render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ModelDetailsDialog } from "@/features/try-fair/components/model-picker/model-details-dialog";
import type { APIBaseModelItem } from "@/features/try-fair/types/data-types";

vi.mock("@/components/ui/dialog", () => ({
  Dialog: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));

afterEach(cleanup);

const model = {
  stac_item_id: "dinov3-damage",
  name: "DINO Building Damage",
  category: "building-damage",
  is_pinned: false,
  visibility: "public",
  star_count: 0,
  stac: {
    id: "dinov3-damage",
    links: [],
    assets: {},
    properties: {
      title: "DINO Building Damage",
      description: "Damage per building.",
      keywords: [],
      "mlm:pretrained_source": "https://arxiv.org/abs/1911.09296",
      "fair:metrics_spec": [
        { key: "dmg_macro_f1", name: "Damage macro F1", description: "" },
      ],
      "fair:metrics": { dmg_macro_f1: 0.7553 },
      "fair:split": { train_count: 6177, val_count: 933, test_count: 933 },
      "fair:split_spec": {
        strategy: "spatial",
        description: "Whole tile blocks go to train or val.",
      },
    },
  },
} as unknown as APIBaseModelItem;

const renderDetails = (source: "base" | "local") =>
  render(
    <ModelDetailsDialog
      model={model}
      source={source}
      isSelected={false}
      onClose={vi.fn()}
      onUseModel={vi.fn()}
    />,
  );

const accuracyFacts = () =>
  within(
    screen.getByText("Damage macro F1").closest("dl") as HTMLElement,
  ).getAllByRole("term");

describe("model details accuracy", () => {
  it("names the split the scores were measured on", () => {
    renderDetails("base");
    expect(screen.getByText("Measured on").nextSibling).toHaveTextContent(
      "Test split (933)",
    );
  });

  it("keeps the fine-tuning split out of the accuracy facts", () => {
    renderDetails("base");
    const labels = accuracyFacts().map((term) => term.textContent);
    expect(labels).not.toContain("Fine-tuning split");
    expect(screen.getByText("Fine-tuning split").nextSibling).toHaveTextContent(
      "Spatial",
    );
  });

  it("links a base model's pretraining source", () => {
    renderDetails("base");
    expect(
      screen.getByRole("link", { name: "https://arxiv.org/abs/1911.09296" }),
    ).toHaveAttribute("href", "https://arxiv.org/abs/1911.09296");
  });

  it("shows a pretraining source name as plain text", () => {
    const named = {
      ...model,
      stac: {
        ...model.stac,
        properties: {
          ...model.stac.properties,
          "mlm:pretrained_source": "ImageNet",
        },
      },
    } as unknown as APIBaseModelItem;
    render(
      <ModelDetailsDialog
        model={named}
        source="base"
        isSelected={false}
        onClose={vi.fn()}
        onUseModel={vi.fn()}
      />,
    );
    expect(screen.getByText("Pretrained on").nextSibling).toHaveTextContent(
      "ImageNet",
    );
    expect(screen.queryByRole("link", { name: "ImageNet" })).toBeNull();
  });

  it("leaves the pretraining source off a local model", () => {
    renderDetails("local");
    expect(screen.queryByText("Pretrained on")).toBeNull();
  });
});

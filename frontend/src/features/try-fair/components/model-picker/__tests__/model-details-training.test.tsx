import { cleanup, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LossChart } from "@/features/try-fair/components/model-picker/model-card-extras";
import { ModelDetailsDialog } from "@/features/try-fair/components/model-picker/model-details-dialog";
import type { APIBaseModelItem } from "@/features/try-fair/types/data-types";

vi.mock("@/components/ui/dialog", () => ({
  Dialog: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));

const METRICS_HREF = "https://data.example/training-metrics.json";

const model = {
  stac_item_id: "freetown-buildings-local",
  name: "Freetown buildings",
  category: "buildings",
  is_pinned: false,
  visibility: "public",
  star_count: 0,
  stac: {
    id: "freetown-buildings-local",
    links: [],
    assets: { "training-metrics": { href: METRICS_HREF } },
    properties: {
      title: "Freetown buildings",
      keywords: [],
      "fair:dataset_id": "freetown-buildings-ds",
      "fair:labeled_chip_count": 64,
      "fair:training_started_at": "2026-12-08T12:00:00Z",
      "fair:training_duration_seconds": 4,
      "mlm:hyperparameters": { "training.batch_size": 8 },
    },
  },
} as unknown as APIBaseModelItem;

const renderDetails = (item = model, source: "base" | "local" = "local") =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ModelDetailsDialog
        model={item}
        source={source}
        isSelected={false}
        onClose={vi.fn()}
        onUseModel={vi.fn()}
      />
    </QueryClientProvider>,
  );

beforeEach(() => {
  vi.restoreAllMocks();
  vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
    Response.json({
      epochs: [1, 2, 3],
      train_loss: [3.5902, 3.8189, 3.6524],
      val_loss: [3.62, 3.55, 3.5158],
    }),
  );
});

afterEach(cleanup);

const withScores = (scores: Record<string, unknown>) =>
  ({
    ...model,
    stac: {
      ...model.stac,
      properties: {
        ...model.stac.properties,
        "fair:metrics_spec": [{ key: "f1", name: "Road F1" }],
        "fair:metrics": { f1: 0.067 },
        ...scores,
      },
    },
  }) as APIBaseModelItem;

describe("Accuracy section", () => {
  it("shows each score's change from the base model beside the score", () => {
    renderDetails(withScores({ "fair:baseline_metrics": { f1: 0.027 } }));
    expect(screen.getByText("Road F1").nextSibling).toHaveTextContent(
      /^0\.067, change from the base model: \+0\.040$/,
    );
    expect(
      screen.getByText(/change from the base model, scored on the same split/),
    ).toBeInTheDocument();
  });

  it("shows no change or explanation when the base model was not scored", () => {
    renderDetails(withScores({}));
    expect(screen.getByText("Road F1").nextSibling).toHaveTextContent(
      /^0\.067$/,
    );
    expect(screen.queryByText(/change from the base model/)).toBeNull();
    expect(screen.queryByRole("button", { name: "About accuracy" })).toBeNull();
  });
});

describe("Training section", () => {
  it("shows the training date and duration as separate facts", () => {
    renderDetails();
    expect(screen.getByText("Trained on").nextSibling).toHaveTextContent(
      /^\d{1,2} Dec 2026$/,
    );
    expect(screen.getByText("Training time").nextSibling).toHaveTextContent(
      /^4 s$/,
    );
  });

  it("lists a base model's training defaults with their descriptions", () => {
    renderDetails(
      {
        ...model,
        stac: {
          ...model.stac,
          assets: {},
          properties: {
            title: "Roads",
            keywords: [],
            "mlm:hyperparameters": {
              "training.epochs": 5,
              "inference.confidence_threshold": 0.08,
            },
            "fair:hyperparameters_spec": [
              {
                key: "epochs",
                type: "int",
                default: 5,
                description: "Fine-tuning epochs.",
              },
            ],
          },
        },
      } as unknown as APIBaseModelItem,
      "base",
    );
    expect(screen.getByText("Fine-tuning defaults")).toBeInTheDocument();
    expect(screen.getByText("Epochs").nextSibling).toHaveTextContent("5");
    expect(screen.getByLabelText("About Epochs")).toBeInTheDocument();
    expect(screen.getByText("Fine-tuning epochs.")).toBeInTheDocument();
  });

  it("leaves the section out for a base model without training settings", () => {
    renderDetails(
      {
        ...model,
        stac: {
          ...model.stac,
          assets: {},
          properties: {
            title: "Roads",
            keywords: [],
            "mlm:hyperparameters": { "inference.confidence_threshold": 0.08 },
          },
        },
      } as unknown as APIBaseModelItem,
      "base",
    );
    expect(screen.queryByText("Fine-tuning defaults")).toBeNull();
  });

  it("lists training settings in the same grid as the dataset facts", () => {
    renderDetails();
    const grid = screen.getByText("Labelled chips").closest("dl")!;
    expect(within(grid).getByText("Batch Size").nextSibling).toHaveTextContent(
      "8",
    );
  });

  it("marks every epoch and gives each line its final loss at axis precision", async () => {
    renderDetails();
    expect(await screen.findByText(/^Train loss/)).toHaveTextContent(
      /^Train loss3\.65$/,
    );
    expect(screen.getByText(/^Validation loss/)).toHaveTextContent(
      /^Validation loss3\.52$/,
    );
    const chart = screen.getByRole("img", {
      name: "Train and validation loss over 3 epochs",
    });
    expect(chart.querySelectorAll("circle")).toHaveLength(6);
  });

  it("leaves out the epoch dots when the axis skips epochs", async () => {
    const losses = Array.from({ length: 11 }, (_, index) => 1 - index / 20);
    vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
      Response.json({ train_loss: losses, val_loss: losses }),
    );
    render(
      <QueryClientProvider client={new QueryClient()}>
        <LossChart href={METRICS_HREF} />
      </QueryClientProvider>,
    );
    const chart = await screen.findByRole("img", {
      name: "Train and validation loss over 11 epochs",
    });
    expect(chart.querySelectorAll("polyline")).toHaveLength(2);
    expect(chart.querySelectorAll("circle")).toHaveLength(0);
  });
});

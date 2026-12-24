import { cleanup, fireEvent, render, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PredictionRequestStatus } from "@/enums";
import type { TOfflinePrediction } from "@/types";
import { MapRequestsTable } from "../map-requests-table";

vi.mock("@shoelace-style/shoelace/dist/react/tooltip/index.js", () => ({
  default: ({ open, children }: { open?: boolean; children?: ReactNode }) => (
    <div data-testid="tooltip" data-open={String(open)}>
      {children}
    </div>
  ),
}));

vi.mock("@/features/try-fair/hooks/use-try-fair-params", () => ({
  useTryFairParams: () => ({ mappingMode: "advanced" }),
}));

vi.mock("react-router-dom", () => ({ useNavigate: () => vi.fn() }));

afterEach(cleanup);

const request = (overrides: Partial<TOfflinePrediction>): TOfflinePrediction =>
  ({
    id: 1,
    description: "Request 1",
    category: "buildings",
    model_name: "YOLO_V8_V2",
    status: PredictionRequestStatus.RUNNING,
    results_ready: false,
    submitted_at: "2024-12-25T10:00:00Z",
    ...overrides,
  }) as TOfflinePrediction;

describe("MapRequestsTable", () => {
  it("keeps the pinned progress open and uses the latest actions when the list refreshes", () => {
    const first = vi.fn();
    const second = vi.fn();
    const { container, rerender } = render(
      <MapRequestsTable
        requests={[request({ stage: "downloading_imagery" })]}
        isPending={false}
        isError={false}
        onViewResult={first}
      />,
    );
    const table = () => within(container.querySelector("table")!);
    fireEvent.click(table().getByRole("button", { name: "View progress" }));
    const tooltip = () =>
      table()
        .getByRole("button", { name: "View progress" })
        .closest("[data-testid=tooltip]") as HTMLElement;
    expect(tooltip().dataset.open).toBe("true");

    rerender(
      <MapRequestsTable
        requests={[request({ stage: "predicting" })]}
        isPending={false}
        isError={false}
        onViewResult={second}
      />,
    );
    expect(tooltip().dataset.open).toBe("true");
    expect(table().getByText("Predicting").closest("li")).toHaveAttribute(
      "aria-current",
      "step",
    );

    const finished = request({
      stage: null,
      status: PredictionRequestStatus.COMPLETED,
      results_ready: true,
    });
    rerender(
      <MapRequestsTable
        requests={[finished]}
        isPending={false}
        isError={false}
        onViewResult={second}
      />,
    );
    fireEvent.click(table().getByRole("button", { name: "View result" }));
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledWith(finished);
  });
});

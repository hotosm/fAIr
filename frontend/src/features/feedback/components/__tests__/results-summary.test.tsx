import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ResultsSummary } from "@/features/feedback/components/results-summary";

afterEach(cleanup);

describe("ResultsSummary clear button", () => {
  it("clears the results when pressed", () => {
    const onClear = vi.fn();
    render(
      <ResultsSummary
        detectedCount={3}
        onProvideFeedback={() => {}}
        onClear={onClear}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Clear results" }));
    expect(onClear).toHaveBeenCalledOnce();
  });

  it("is left out when clearing isn't offered", () => {
    render(<ResultsSummary detectedCount={3} onProvideFeedback={() => {}} />);
    expect(
      screen.queryByRole("button", { name: "Clear results" }),
    ).not.toBeInTheDocument();
  });

  it("can't clear while a prediction runs", () => {
    render(
      <ResultsSummary
        detectedCount={3}
        onProvideFeedback={() => {}}
        onClear={() => {}}
        disabled
      />,
    );
    expect(
      screen.getByRole("button", { name: "Clear results" }),
    ).toBeDisabled();
  });
});

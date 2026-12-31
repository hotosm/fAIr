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

describe("ResultsSummary swatches", () => {
  const swatches = () =>
    screen
      .getAllByRole("listitem")
      .slice(1)
      .map((row) => row.querySelector("span")?.className);

  it("shows green and red marks without class colours", () => {
    render(
      <ResultsSummary
        detectedCount={3}
        validCount={1}
        invalidCount={1}
        onProvideFeedback={() => {}}
      />,
    );
    expect(swatches()).toEqual([
      expect.stringContaining("border-[#23C16B]"),
      expect.stringContaining("border-[#D63F40]"),
    ]);
  });

  it("shows the strong outline and grey over colour-coded classes", () => {
    render(
      <ResultsSummary
        detectedCount={3}
        validCount={1}
        invalidCount={1}
        onProvideFeedback={() => {}}
        classColored
      />,
    );
    expect(swatches()).toEqual([
      expect.stringContaining("border-2 border-dark"),
      expect.stringContaining("border-[#A6A6A6]"),
    ]);
  });
});

describe("ResultsSummary detected swatch", () => {
  const detectedSwatch = () =>
    screen.getAllByRole("listitem")[0].querySelector("span")?.className;

  it("is a square for shapes and a dot for points", () => {
    const { rerender } = render(
      <ResultsSummary detectedCount={3} onProvideFeedback={() => {}} />,
    );
    expect(detectedSwatch()).not.toContain("rounded-full");
    rerender(
      <ResultsSummary
        detectedCount={3}
        onProvideFeedback={() => {}}
        pointOutput
      />,
    );
    expect(detectedSwatch()).toContain("rounded-full");
  });
});

describe("ResultsSummary counts", () => {
  it("writes large counts with thousands separators", () => {
    render(
      <ResultsSummary detectedCount={227056} onProvideFeedback={() => {}} />,
    );
    expect(screen.getByText("227,056 features detected")).toBeInTheDocument();
  });
});

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ResultsSummary } from "@/features/feedback/components/results-summary";

const hint = "Select a feature on the map to mark it valid or invalid.";

afterEach(cleanup);

describe("ResultsSummary marking hint", () => {
  it("says how to mark results when shapes can be marked", () => {
    render(
      <ResultsSummary detectedCount={3} onProvideFeedback={() => {}} canMark />,
    );
    expect(screen.getByText(hint)).toBeInTheDocument();
  });

  it.each([
    ["marking is off", 3, false],
    ["nothing was found", 0, true],
  ])("leaves the hint out when %s", (_case, detectedCount, canMark) => {
    render(
      <ResultsSummary
        detectedCount={detectedCount}
        onProvideFeedback={() => {}}
        canMark={canMark}
      />,
    );
    expect(screen.queryByText(hint)).not.toBeInTheDocument();
  });
});

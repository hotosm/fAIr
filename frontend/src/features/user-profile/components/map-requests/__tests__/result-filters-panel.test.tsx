import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ResultFiltersPanel } from "@/features/user-profile/components/map-requests/result-filters-panel";
import { NO_RESULT_FILTER } from "@/features/user-profile/components/map-requests/result-filters";

const OPTIONS = {
  thresholds: [{ name: "confidence", label: "confidence" }],
  choices: [
    {
      name: "class",
      label: "class",
      options: [
        { value: 1, label: "Tree" },
        { value: 2, label: "Tree group" },
      ],
    },
  ],
};

afterEach(cleanup);

describe("ResultFiltersPanel", () => {
  it("reports how many features are shown", () => {
    render(
      <ResultFiltersPanel
        options={OPTIONS}
        filter={NO_RESULT_FILTER}
        onChange={vi.fn()}
        shown={120}
        total={320}
      />,
    );
    expect(screen.getByRole("status")).toHaveTextContent("Showing 120 of 320");
    expect(
      screen.getByRole("group", { name: "Filter results" }),
    ).not.toHaveAttribute("open");
  });

  it("gives only the total for a result drawn from tiles", () => {
    render(
      <ResultFiltersPanel
        options={OPTIONS}
        filter={NO_RESULT_FILTER}
        onChange={vi.fn()}
        total={227056}
      />,
    );
    expect(screen.getByRole("status")).toHaveTextContent("227,056 features");
  });

  it("calls the count of a result drawn from tiles a total once a filter is set", () => {
    render(
      <ResultFiltersPanel
        options={OPTIONS}
        filter={{ ...NO_RESULT_FILTER, minimums: { confidence: 0.9 } }}
        onChange={vi.fn()}
        total={227056}
      />,
    );
    expect(screen.getByRole("status")).toHaveTextContent("227,056 total");
  });

  it("sets a minimum from the slider", () => {
    const onChange = vi.fn();
    render(
      <ResultFiltersPanel
        options={OPTIONS}
        filter={NO_RESULT_FILTER}
        onChange={onChange}
        shown={1}
        total={1}
      />,
    );
    fireEvent.change(screen.getByLabelText("Minimum confidence"), {
      target: { value: "0.6" },
    });
    expect(onChange).toHaveBeenCalledWith({
      minimums: { confidence: 0.6 },
      hidden: {},
    });
  });

  it("hides and shows a class from its checkbox", () => {
    const onChange = vi.fn();
    const { rerender } = render(
      <ResultFiltersPanel
        options={OPTIONS}
        filter={NO_RESULT_FILTER}
        onChange={onChange}
        shown={1}
        total={1}
      />,
    );
    fireEvent.click(screen.getByRole("checkbox", { name: "Tree group" }));
    expect(onChange).toHaveBeenLastCalledWith({
      minimums: {},
      hidden: { class: [2] },
    });

    rerender(
      <ResultFiltersPanel
        options={OPTIONS}
        filter={{ minimums: {}, hidden: { class: [2] } }}
        onChange={onChange}
        shown={1}
        total={1}
      />,
    );
    expect(
      screen.getByRole("checkbox", { name: "Tree group" }),
    ).not.toBeChecked();
    fireEvent.click(screen.getByRole("checkbox", { name: "Tree group" }));
    expect(onChange).toHaveBeenLastCalledWith({
      minimums: {},
      hidden: { class: [] },
    });
  });

  it("renders nothing when the model declares nothing to filter", () => {
    const { container } = render(
      <ResultFiltersPanel
        options={{ thresholds: [], choices: [] }}
        filter={NO_RESULT_FILTER}
        onChange={vi.fn()}
        shown={1}
        total={1}
      />,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it("resets every filter, and stays off until one is set", () => {
    const onChange = vi.fn();
    const { rerender } = render(
      <ResultFiltersPanel
        options={OPTIONS}
        filter={NO_RESULT_FILTER}
        onChange={onChange}
        shown={1}
        total={1}
      />,
    );
    expect(
      screen.getByRole("button", { name: "Reset filters" }),
    ).toBeDisabled();

    // A slider back at 0 and a box ticked again change nothing.
    rerender(
      <ResultFiltersPanel
        options={OPTIONS}
        filter={{ minimums: { confidence: 0 }, hidden: { class: [] } }}
        onChange={onChange}
        shown={1}
        total={1}
      />,
    );
    expect(
      screen.getByRole("button", { name: "Reset filters" }),
    ).toBeDisabled();

    rerender(
      <ResultFiltersPanel
        options={OPTIONS}
        filter={{ minimums: { confidence: 0.6 }, hidden: { class: [2] } }}
        onChange={onChange}
        shown={1}
        total={1}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Reset filters" }));
    expect(onChange).toHaveBeenCalledWith(NO_RESULT_FILTER);
  });

  it("says the download keeps every feature while a filter is on", () => {
    const note =
      "Download results saves every feature, including the hidden ones.";
    const { rerender } = render(
      <ResultFiltersPanel
        options={OPTIONS}
        filter={NO_RESULT_FILTER}
        onChange={vi.fn()}
        shown={3}
        total={3}
      />,
    );
    expect(screen.queryByText(note)).not.toBeInTheDocument();
    rerender(
      <ResultFiltersPanel
        options={OPTIONS}
        filter={{ minimums: { confidence: 0.6 }, hidden: {} }}
        onChange={vi.fn()}
        shown={1}
        total={3}
      />,
    );
    expect(screen.getByText(note)).toBeInTheDocument();
  });
});

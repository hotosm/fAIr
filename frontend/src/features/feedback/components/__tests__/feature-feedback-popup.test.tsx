import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FeatureFeedbackPopup } from "@/features/feedback/components/feature-feedback-popup";

afterEach(cleanup);

describe("FeatureFeedbackPopup", () => {
  it("shows the count and clears a selection of several features", () => {
    const onClearSelection = vi.fn();
    render(
      <FeatureFeedbackPopup
        x={0}
        y={0}
        verdict={undefined}
        onVerdict={vi.fn()}
        selectedCount={3}
        onClearSelection={onClearSelection}
      />,
    );
    expect(screen.getByText("3 selected")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Clear selection" }));
    expect(onClearSelection).toHaveBeenCalledOnce();
  });

  it("leaves out the count and Clear for one feature", () => {
    render(
      <FeatureFeedbackPopup
        x={0}
        y={0}
        verdict={undefined}
        onVerdict={vi.fn()}
      />,
    );
    expect(screen.queryByText(/selected/)).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Clear selection" }),
    ).toBeNull();
  });

  it("locks the thumbs while the marks save", () => {
    render(
      <FeatureFeedbackPopup
        x={0}
        y={0}
        verdict={undefined}
        onVerdict={vi.fn()}
        isPending
      />,
    );
    expect(screen.getByRole("group")).toHaveAttribute("aria-busy", "true");
    expect(
      screen.getByRole("button", { name: "Mark as valid" }),
    ).toBeDisabled();
  });

  it("stays inside the map at its left and bottom edges", () => {
    const map = document.createElement("div");
    Object.defineProperties(map, {
      clientWidth: { value: 390 },
      clientHeight: { value: 300 },
    });
    const fakes = {
      offsetParent: () => map,
      offsetWidth: () => 200,
      offsetHeight: () => 50,
    };
    const originals = Object.keys(fakes).map(
      (name) =>
        [
          name,
          Object.getOwnPropertyDescriptor(HTMLElement.prototype, name),
        ] as const,
    );
    for (const [name, get] of Object.entries(fakes)) {
      Object.defineProperty(HTMLElement.prototype, name, {
        get,
        configurable: true,
      });
    }
    try {
      const { container, rerender } = render(
        <FeatureFeedbackPopup
          x={10}
          y={290}
          verdict={undefined}
          onVerdict={vi.fn()}
        />,
      );
      const popup = container.querySelector<HTMLElement>(
        "[data-feature-feedback-popup]",
      );
      // Half the width plus the 8 px margin; the height plus the margin.
      expect(popup?.style.left).toBe("108px");
      expect(popup?.style.top).toBe("242px");
      // Moved off the feature, so the arrow would point at the wrong spot.
      expect(popup?.querySelector("[aria-hidden]")).toBeNull();
      expect(popup).not.toHaveClass("invisible");

      // A feature panned out of view takes its popup with it.
      rerender(
        <FeatureFeedbackPopup
          x={-40}
          y={120}
          verdict={undefined}
          onVerdict={vi.fn()}
        />,
      );
      expect(popup).toHaveClass("invisible");
    } finally {
      for (const [name, descriptor] of originals) {
        if (descriptor)
          Object.defineProperty(HTMLElement.prototype, name, descriptor);
      }
    }
  });
});

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ToolTipPlacement } from "@/enums";
import ToolTip from "../tooltip";

vi.mock("@shoelace-style/shoelace/dist/react/tooltip/index.js", () => ({
  default: ({
    trigger,
    open,
    hoist,
    distance,
    className,
    children,
  }: {
    trigger?: string;
    open?: boolean;
    hoist?: boolean;
    distance?: number;
    className?: string;
    children?: ReactNode;
  }) => (
    <div
      data-testid="tooltip"
      data-trigger={trigger}
      data-open={String(open)}
      data-hoist={String(hoist)}
      data-distance={String(distance)}
      className={className}
    >
      {children}
    </div>
  ),
}));

const renderTooltip = (pinOnClick = true) =>
  render(
    <div>
      <ToolTip
        content="Minimum probability for a feature to be kept."
        pinOnClick={pinOnClick}
      >
        <span>info</span>
      </ToolTip>
      <button type="button">elsewhere</button>
    </div>,
  );

const tooltip = () => screen.getByTestId("tooltip");

describe("ToolTip", () => {
  afterEach(cleanup);

  it("uses hover and focus triggers and starts closed", () => {
    renderTooltip();

    expect(tooltip().dataset.trigger).toBe("hover focus");
    expect(tooltip().dataset.open).toBe("false");
  });

  it("leaves a tooltip without pinOnClick unpinned after a click", () => {
    renderTooltip(false);

    fireEvent.click(screen.getByText("info"));

    expect(tooltip().dataset.trigger).toBeUndefined();
    expect(tooltip().dataset.open).toBe("undefined");
  });

  it("stays open after a click and closes on a click elsewhere", () => {
    renderTooltip();

    fireEvent.click(screen.getByText("info"));
    expect(tooltip().dataset).toMatchObject({
      trigger: "manual",
      open: "true",
    });

    fireEvent.pointerDown(screen.getByText("elsewhere"));
    expect(tooltip().dataset).toMatchObject({
      trigger: "hover focus",
      open: "false",
    });
  });

  it("keeps a pinned tooltip open when its own text is clicked", () => {
    renderTooltip();

    fireEvent.click(screen.getByText("info"));
    fireEvent.pointerDown(
      screen.getByText("Minimum probability for a feature to be kept."),
    );

    expect(tooltip().dataset.open).toBe("true");
  });

  it("keeps Escape on a pinned tooltip from reaching the panel around it", () => {
    const panelEscape = vi.fn();
    document.addEventListener("keydown", panelEscape);
    renderTooltip();

    fireEvent.click(screen.getByText("info"));
    const notCancelled = fireEvent.keyDown(document, { key: "Escape" });
    document.removeEventListener("keydown", panelEscape);

    expect(panelEscape).not.toHaveBeenCalled();
    expect(notCancelled).toBe(false);
  });

  it("closes a pinned tooltip on Escape", () => {
    renderTooltip();

    fireEvent.click(screen.getByText("info"));
    fireEvent.keyDown(document, { key: "Escape" });

    expect(tooltip().dataset).toMatchObject({
      trigger: "hover focus",
      open: "false",
    });
  });

  it("stays open while its parent pins it and goes back to hover after", () => {
    const pinnedTip = (pinned: boolean) => (
      <ToolTip content="Nothing to map" pinned={pinned}>
        <span>Map</span>
      </ToolTip>
    );
    const { rerender } = render(pinnedTip(false));
    expect(tooltip().dataset).toMatchObject({
      trigger: "hover focus",
      open: "false",
    });

    rerender(pinnedTip(true));
    expect(tooltip().dataset).toMatchObject({
      trigger: "manual",
      open: "true",
    });

    rerender(pinnedTip(false));
    expect(tooltip().dataset).toMatchObject({
      trigger: "hover focus",
      open: "false",
    });
  });

  it("passes its distance and class to the Shoelace tooltip", () => {
    render(
      <ToolTip content="Nothing to map" distance={28} className="wide-tip">
        <span>Map</span>
      </ToolTip>,
    );

    expect(tooltip().dataset.distance).toBe("28");
    expect(tooltip()).toHaveClass("wide-tip");
  });

  it("leaves a plain element's tooltip hover-only unless asked to pin", () => {
    render(
      <ToolTip content="Zoom In">
        <span>+</span>
      </ToolTip>,
    );

    fireEvent.click(screen.getByText("+"));

    expect(tooltip().dataset).toMatchObject({ open: "undefined" });
    expect(tooltip().dataset.trigger).toBeUndefined();
  });

  it("pins over a button child without wrapping it in another button", () => {
    render(
      <ToolTip content="RuntimeError: run_inference failed" pinOnClick>
        <button type="button">Failed</button>
      </ToolTip>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Failed" }));

    expect(screen.getAllByRole("button")).toHaveLength(1);
    expect(tooltip().dataset.open).toBe("true");
  });

  it("marks top and bottom tooltips to keep off the screen edges, not side ones", () => {
    render(
      <>
        <ToolTip content="Above">
          <span>top</span>
        </ToolTip>
        <ToolTip content="Beside" placement={ToolTipPlacement.RIGHT}>
          <span>right</span>
        </ToolTip>
      </>,
    );

    const [above, beside] = screen.getAllByTestId("tooltip");
    expect(above).toHaveClass("tooltip-off-screen-edges");
    expect(beside).not.toHaveClass("tooltip-off-screen-edges");
  });

  it("adds no wrapper around a tooltip that does not pin", () => {
    const { container } = render(
      <ToolTip content="Zoom In">
        <span>+</span>
      </ToolTip>,
    );

    expect(container.firstElementChild).toBe(tooltip());
  });

  it("passes hoist to SlTooltip, so a scrolling panel can't clip it", () => {
    renderTooltip(false);
    expect(tooltip().dataset.hoist).toBe("true");
  });
});

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TRY_FAIR_HOVER_DETAILS_LOCAL_STORAGE_KEY } from "@/config";
import { TryFairResolution } from "@/enums/try-fair";
import { AdvancedSettingsPanel } from "@/features/try-fair/components/advanced-settings-panel";
import { setShowHoverDetails } from "@/features/try-fair/hooks/use-show-hover-details";

const renderPanel = (
  resolution: TryFairResolution | number,
  isParametersDefault = true,
  modelZoom = { recommended: 19, min: 16, max: 22 },
) => {
  const onApply = vi.fn();
  const onReset = vi.fn();
  const panel = (shownResolution: TryFairResolution | number) => (
    <AdvancedSettingsPanel
      closePanel={vi.fn()}
      inferenceParams={[
        {
          key: "confidence_threshold",
          value: 0.5,
          spec: {
            key: "confidence_threshold",
            type: "float",
            default: 0.5,
            min: 0,
            description: "Minimum confidence",
          },
        },
        {
          key: "merge",
          value: false,
          spec: {
            key: "merge",
            type: "bool",
            default: false,
            description: "Merge",
          },
        },
        {
          key: "mode",
          value: "a",
          spec: {
            key: "mode",
            type: "str",
            default: "a",
            values: ["a", "b"],
            description: "Mode",
          },
        },
        {
          key: "min_area",
          value: 4,
          spec: {
            key: "min_area",
            type: "int",
            default: 4,
            min: 0,
            description: "Smallest area kept",
          },
        },
      ]}
      paramValues={{}}
      resolution={shownResolution}
      modelZoom={modelZoom}
      onApply={onApply}
      onReset={onReset}
      isPredicting={false}
      isParametersDefault={isParametersDefault}
    />
  );
  const { rerender } = render(panel(resolution));
  return {
    onApply,
    onReset,
    setResolution: (next: TryFairResolution | number) => rerender(panel(next)),
  };
};

describe("AdvancedSettingsPanel", () => {
  afterEach(() => {
    cleanup();
    setShowHoverDetails(true);
    localStorage.clear();
  });

  it("turns hover details off at once, without Apply, and remembers it", () => {
    const { onApply } = renderPanel(TryFairResolution.MID);
    const hoverSwitch = screen.getByRole("checkbox", {
      name: "Show details on hover",
    });
    expect(hoverSwitch).toBeChecked();
    fireEvent.click(hoverSwitch);
    expect(hoverSwitch).not.toBeChecked();
    expect(onApply).not.toHaveBeenCalled();
    expect(
      JSON.parse(
        localStorage.getItem(TRY_FAIR_HOVER_DETAILS_LOCAL_STORAGE_KEY) ?? "{}",
      ).state,
    ).toEqual({ showHoverDetails: false });
  });

  it.each([
    [TryFairResolution.HIGH, "20"],
    [17, "17"],
  ])("shows resolution %s as zoom %s", (resolution, zoom) => {
    renderPanel(resolution);
    expect(screen.getAllByRole("textbox")[0]).toHaveValue(zoom);
  });

  const zoomBox = () => screen.getAllByRole("textbox")[0];
  const confidenceBox = () => screen.getAllByRole("textbox")[1];
  const apply = () =>
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));

  it("applies nothing until Apply, then everything at once", () => {
    const { onApply } = renderPanel(TryFairResolution.MID);
    fireEvent.change(zoomBox(), { target: { value: "17" } });
    fireEvent.change(screen.getAllByRole("slider")[1], {
      target: { value: "0.7" },
    });
    fireEvent.click(screen.getAllByRole("checkbox")[0]);
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "b" } });
    expect(onApply).not.toHaveBeenCalled();
    apply();
    expect(onApply).toHaveBeenCalledExactlyOnceWith({
      resolution: 17,
      params: { confidence_threshold: 0.7, merge: true, mode: "b" },
    });
  });

  it("leaves zoom out when only a model parameter changed", () => {
    const { onApply } = renderPanel(TryFairResolution.MID);
    fireEvent.change(confidenceBox(), { target: { value: "0.8" } });
    apply();
    expect(onApply).toHaveBeenCalledWith({
      resolution: undefined,
      params: { confidence_threshold: 0.8 },
    });
  });

  it("holds a zoom typed digit by digit", () => {
    renderPanel(TryFairResolution.MID);
    fireEvent.change(zoomBox(), { target: { value: "" } });
    fireEvent.change(zoomBox(), { target: { value: "2" } });
    expect(zoomBox()).toHaveValue("2");
  });

  it("holds a decimal confidence typed digit by digit", () => {
    renderPanel(TryFairResolution.MID);
    fireEvent.change(confidenceBox(), { target: { value: "0." } });
    expect(confidenceBox()).toHaveValue("0.");
  });

  it.each(["23", "2", ""])(
    "won't apply the zoom %o, outside 16 to 22",
    (zoom) => {
      renderPanel(TryFairResolution.MID);
      fireEvent.change(zoomBox(), { target: { value: zoom } });
      expect(screen.getByRole("button", { name: "Apply" })).toBeDisabled();
      expect(zoomBox()).toHaveAccessibleDescription(
        "Enter a whole number from 16 to 22",
      );
    },
  );

  it("accepts only the zooms the model declares", () => {
    renderPanel(TryFairResolution.LOW, true, {
      recommended: 18,
      min: 17,
      max: 19,
    });
    fireEvent.change(zoomBox(), { target: { value: "20" } });
    expect(screen.getByRole("button", { name: "Apply" })).toBeDisabled();
    expect(zoomBox()).toHaveAccessibleDescription(
      "Enter a whole number from 17 to 19",
    );
  });

  it("has nothing to apply before an edit", () => {
    renderPanel(TryFairResolution.MID);
    expect(screen.getByRole("button", { name: "Apply" })).toBeDisabled();
  });

  it("drops the draft on Reset", () => {
    const { onReset, onApply } = renderPanel(TryFairResolution.MID);
    fireEvent.change(zoomBox(), { target: { value: "17" } });
    fireEvent.click(screen.getByRole("button", { name: "Reset" }));
    expect(onReset).toHaveBeenCalled();
    expect(zoomBox()).toHaveValue("19");
    expect(onApply).not.toHaveBeenCalled();
  });

  it("can't reset what is already at its defaults", () => {
    renderPanel(TryFairResolution.MID);
    expect(screen.getByRole("button", { name: "Reset" })).toBeDisabled();
  });

  it("can reset applied values", () => {
    renderPanel(17, false);
    expect(screen.getByRole("button", { name: "Reset" })).toBeEnabled();
  });

  it("can reset an unapplied edit", () => {
    renderPanel(TryFairResolution.MID);
    fireEvent.change(zoomBox(), { target: { value: "17" } });
    expect(screen.getByRole("button", { name: "Reset" })).toBeEnabled();
  });

  it("replaces an unapplied zoom when the resolution changes outside the panel", () => {
    const { setResolution } = renderPanel(TryFairResolution.MID);
    fireEvent.change(zoomBox(), { target: { value: "17" } });
    setResolution(TryFairResolution.HIGH);
    expect(zoomBox()).toHaveValue("20");
    expect(screen.getByRole("button", { name: "Apply" })).toBeDisabled();
  });

  it("accepts a typed value above the slider end when the spec doesn't set a max", () => {
    const { onApply } = renderPanel(TryFairResolution.MID);
    fireEvent.change(screen.getAllByRole("textbox")[2], {
      target: { value: "90" },
    });
    apply();
    expect(onApply).toHaveBeenCalledWith({
      resolution: undefined,
      params: { min_area: 90 },
    });
  });

  it("keeps the slider fill inside the track for a value above its end", () => {
    renderPanel(TryFairResolution.MID);
    fireEvent.change(screen.getAllByRole("textbox")[2], {
      target: { value: "90" },
    });
    expect(screen.getAllByRole("slider")[2].style.background).toContain(
      "#6B7478 100%, #E5E7E8 100%",
    );
  });

  it("won't apply a confidence above 1 when its spec doesn't set a max", () => {
    renderPanel(TryFairResolution.MID);
    fireEvent.change(confidenceBox(), { target: { value: "2" } });
    expect(screen.getByRole("button", { name: "Apply" })).toBeDisabled();
  });

  it("has nothing to apply after an edit is undone", () => {
    renderPanel(TryFairResolution.MID);
    fireEvent.click(screen.getAllByRole("checkbox")[0]);
    fireEvent.click(screen.getAllByRole("checkbox")[0]);
    fireEvent.change(zoomBox(), { target: { value: "17" } });
    fireEvent.change(zoomBox(), { target: { value: "19" } });
    expect(screen.getByRole("button", { name: "Apply" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Reset" })).toBeDisabled();
  });
});

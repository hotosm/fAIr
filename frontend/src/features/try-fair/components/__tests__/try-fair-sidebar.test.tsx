import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TryFairMapOutputType, TryFairResolution } from "@/enums/try-fair";
import { TryFairSidebar } from "@/features/try-fair/components/try-fair-sidebar";

const screenSize = vi.hoisted(() => ({ isSmallViewport: false }));
vi.mock("@/hooks/use-screen-size", () => ({ default: () => screenSize }));
vi.mock("@/features/try-fair/hooks/use-try-fair-params", () => ({
  useTryFairParams: () => ({ mappingMode: "advanced" }),
}));
vi.mock("@/app/providers/auth-provider", () => ({
  useAuth: () => ({ isAuthenticated: true }),
}));
vi.mock("@/features/try-fair/components/model-picker-modal", () => ({
  ModelPicker: () => null,
}));
vi.mock(
  "@/features/try-fair/components/model-picker/advanced-model-picker-dialog",
  () => ({ AdvancedModelPicker: () => null }),
);
// Shoelace doesn't open or animate in jsdom, so these stand-ins render the content and a button that calls the close callback.
vi.mock("@/components/ui/dropdown", () => ({
  DropDown: ({
    children,
    triggerComponent,
    onDropdownHide,
  }: {
    children: ReactNode;
    triggerComponent: ReactNode;
    onDropdownHide: () => void;
  }) => (
    <div>
      {triggerComponent}
      <button type="button" onClick={onDropdownHide}>
        Hide dropdown
      </button>
      {children}
    </div>
  ),
}));
vi.mock("@/components/ui/dialog", () => ({
  Dialog: ({
    children,
    isOpened,
    closeDialog,
  }: {
    children: ReactNode;
    isOpened: boolean;
    closeDialog: () => void;
  }) => (
    <div data-testid="sheet" data-open={isOpened}>
      <button type="button" onClick={closeDialog}>
        Dismiss sheet
      </button>
      {children}
    </div>
  ),
}));

const renderSidebar = () => {
  const onApplyAdvancedSettings = vi.fn();
  const sidebar = (isPredicting: boolean) => (
    <TryFairSidebar
      selectedModel={null}
      models={[]}
      modelsLoading={false}
      onSelectModel={vi.fn()}
      outputType={TryFairMapOutputType.POLYGON}
      onOutputTypeChange={vi.fn()}
      resolution={TryFairResolution.MID}
      onResolutionChange={vi.fn()}
      inferenceParams={[
        {
          key: "simplify_m",
          value: 0.5,
          spec: {
            key: "simplify_m",
            type: "float",
            default: 0.5,
            min: 0,
            max: 2,
            description: "Simplify",
          },
        },
      ]}
      paramValues={{}}
      onParamChange={vi.fn()}
      onApplyAdvancedSettings={onApplyAdvancedSettings}
      onResetParameters={vi.fn()}
      isParametersDefault
      onMap={vi.fn()}
      onCancelPrediction={vi.fn()}
      isPredicting={isPredicting}
      isMapButtonDisabled={false}
    />
  );
  const { rerender } = render(sidebar(false));
  return {
    onApplyAdvancedSettings,
    setPredicting: (isPredicting: boolean) => rerender(sidebar(isPredicting)),
  };
};
const zoomBox = () => screen.getAllByRole("textbox")[0];
const typeZoom = (zoom: string) =>
  fireEvent.change(zoomBox(), { target: { value: zoom } });

describe("TryFairSidebar Advanced Settings", () => {
  afterEach(cleanup);

  it("drops an unapplied edit when the desktop panel closes", () => {
    screenSize.isSmallViewport = false;
    renderSidebar();
    typeZoom("17");
    fireEvent.click(screen.getByRole("button", { name: "Hide dropdown" }));
    expect(zoomBox()).toHaveValue("19");
  });

  it("drops an unapplied edit when a prediction starts", () => {
    screenSize.isSmallViewport = false;
    const { setPredicting } = renderSidebar();
    typeZoom("17");
    setPredicting(true);
    setPredicting(false);
    expect(zoomBox()).toHaveValue("19");
  });

  it("closes the phone sheet on Apply", () => {
    screenSize.isSmallViewport = true;
    const { onApplyAdvancedSettings } = renderSidebar();
    fireEvent.click(screen.getByRole("button", { name: /Advanced Settings/ }));
    expect(screen.getByTestId("sheet")).toHaveAttribute("data-open", "true");
    typeZoom("17");
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));
    expect(onApplyAdvancedSettings).toHaveBeenCalledWith({
      resolution: 17,
      params: {},
    });
    expect(screen.getByTestId("sheet")).toHaveAttribute("data-open", "false");
  });

  it("drops an unapplied edit when the phone sheet is dismissed", () => {
    screenSize.isSmallViewport = true;
    renderSidebar();
    fireEvent.click(screen.getByRole("button", { name: /Advanced Settings/ }));
    typeZoom("17");
    fireEvent.click(screen.getByRole("button", { name: "Dismiss sheet" }));
    expect(zoomBox()).toHaveValue("19");
  });
});

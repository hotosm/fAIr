import {
  act,
  createEvent,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TryFairMapOutputType, TryFairResolution } from "@/enums/try-fair";
import { TryFairSidebar } from "@/features/try-fair/components/try-fair-sidebar";
import type {
  BaseModelStacItem,
  InferenceParam,
} from "@/features/try-fair/api/stac";
import type { MapUnavailableReason } from "@/features/try-fair/components/map-unavailable-notice";

// jsdom never receives the props React passes to Shoelace's tooltip, so a stand-in records them.
vi.mock("@shoelace-style/shoelace/dist/react/tooltip/index.js", async () => {
  const { createElement } = await import("react");
  return {
    default: ({
      open,
      trigger,
      distance,
      className,
      children,
    }: {
      open?: boolean;
      trigger?: string;
      distance?: number;
      className?: string;
      children?: ReactNode;
    }) =>
      createElement(
        "sl-tooltip",
        {
          "data-open": String(open),
          "data-trigger": String(trigger),
          "data-distance": String(distance),
          className,
        },
        children,
      ),
  };
});
const screenSize = vi.hoisted(() => ({ isSmallViewport: false }));
vi.mock("@/hooks/use-screen-size", () => ({ default: () => screenSize }));
const params = vi.hoisted(() => ({ mappingMode: "advanced" }));
vi.mock("@/features/try-fair/hooks/use-try-fair-params", () => ({
  useTryFairParams: () => params,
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

const simplifyParam: InferenceParam = {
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
};

const renderSidebar = ({
  selectedModel = null,
  paramValues = {},
  mapUnavailableReason = null,
  inferenceParams = [simplifyParam],
  isMapButtonDisabled = false,
  isMapped = false,
}: {
  selectedModel?: BaseModelStacItem | null;
  paramValues?: Record<string, number>;
  mapUnavailableReason?: MapUnavailableReason | null;
  inferenceParams?: InferenceParam[];
  isMapButtonDisabled?: boolean;
  isMapped?: boolean;
} = {}) => {
  const onApplyAdvancedSettings = vi.fn();
  const onParamChange = vi.fn();
  const onChangeModelInput = vi.fn();
  const onResolutionChange = vi.fn();
  const sidebar = (isPredicting: boolean) => (
    <TryFairSidebar
      selectedModel={selectedModel}
      models={[]}
      modelsLoading={false}
      onSelectModel={vi.fn()}
      outputType={TryFairMapOutputType.POLYGON}
      onOutputTypeChange={vi.fn()}
      resolution={TryFairResolution.MID}
      onResolutionChange={onResolutionChange}
      groundLatitude={27.93}
      inferenceParams={inferenceParams}
      paramValues={paramValues}
      onParamChange={onParamChange}
      onApplyAdvancedSettings={onApplyAdvancedSettings}
      onResetParameters={vi.fn()}
      isParametersDefault
      onMap={vi.fn()}
      onCancelPrediction={vi.fn()}
      isPredicting={isPredicting}
      predictStages={[
        { key: "model", label: "Starting the model", done: true },
        {
          key: "buildings_geojson_uri",
          label: "Fetching building footprints",
          done: false,
        },
      ]}
      isMapButtonDisabled={isMapButtonDisabled}
      isMapped={isMapped}
      modelInput={{
        title: "Freetown drone",
        subtext: "OpenAerialMap",
        thumbnails: [],
      }}
      onChangeModelInput={onChangeModelInput}
      mapUnavailableReason={mapUnavailableReason}
    />
  );
  const { rerender } = render(sidebar(false));
  return {
    onApplyAdvancedSettings,
    onParamChange,
    onChangeModelInput,
    onResolutionChange,
    setPredicting: (isPredicting: boolean) => rerender(sidebar(isPredicting)),
  };
};
const zoomBox = () => screen.getAllByRole("textbox")[0];
// jsdom has no PointerEvent, so fireEvent drops pointerType unless it is set on the event.
const releasePointer = (element: HTMLElement, pointerType: string) => {
  const event = createEvent.pointerUp(element);
  Object.defineProperty(event, "pointerType", { value: pointerType });
  fireEvent(element, event);
};
const typeZoom = (zoom: string) =>
  fireEvent.change(zoomBox(), { target: { value: zoom } });

describe("TryFairSidebar Advanced settings", () => {
  afterEach(() => {
    cleanup();
    screenSize.isSmallViewport = false;
  });

  it("says why Map is off in the Map button's tooltip on wide screens", () => {
    renderSidebar({ isMapButtonDisabled: true, isMapped: true });
    const tip = screen.getByText("Map").closest("sl-tooltip");
    expect(tip).toHaveTextContent(
      "This area is already mapped. Move the box or change the settings to map again.",
    );
    expect(tip).toHaveAttribute("data-distance", "28");
    expect(tip).toHaveClass("[--max-width:24rem]");
  });

  it("opens the Map tooltip for 3 seconds when the disabled Map is tapped", () => {
    vi.useFakeTimers();
    try {
      screenSize.isSmallViewport = true;
      renderSidebar({ isMapButtonDisabled: true, isMapped: true });
      const tip = () => screen.getByText("Map").closest("sl-tooltip");
      expect(tip()).toHaveAttribute("data-open", "false");

      releasePointer(screen.getByText("Map"), "touch");
      expect(tip()).toHaveAttribute("data-open", "true");

      act(() => vi.advanceTimersByTime(2999));
      expect(tip()).toHaveAttribute("data-open", "true");
      act(() => vi.advanceTimersByTime(1));
      expect(tip()).toHaveAttribute("data-open", "false");
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps the Map tooltip closed after Stop is pressed during a run", () => {
    const { setPredicting } = renderSidebar({
      isMapButtonDisabled: true,
      isMapped: true,
    });
    setPredicting(true);
    releasePointer(screen.getByText("Stop"), "touch");
    setPredicting(false);

    expect(screen.getByText("Map").closest("sl-tooltip")).toHaveAttribute(
      "data-open",
      "false",
    );
  });

  it("leaves the Map tooltip to hover after a mouse click", () => {
    renderSidebar({ isMapButtonDisabled: true, isMapped: true });
    releasePointer(screen.getByText("Map"), "mouse");

    expect(screen.getByText("Map").closest("sl-tooltip")).toHaveAttribute(
      "data-trigger",
      "hover focus",
    );
  });

  it("keeps the note for screen readers only, without a line under Map", () => {
    renderSidebar({ isMapButtonDisabled: true, isMapped: true });
    expect(screen.getByRole("status")).toHaveTextContent(
      "This area is already mapped. Move the box or change the settings to map again.",
    );
    expect(screen.getByRole("status")).toHaveClass("sr-only");
  });

  it("shows no up-to-date message before a run", () => {
    renderSidebar({ isMapButtonDisabled: true, isMapped: false });
    expect(screen.queryByText(/already mapped/)).not.toBeInTheDocument();
  });

  it("asks for a model when none is chosen", () => {
    renderSidebar({ mapUnavailableReason: "no-model-chosen" });
    expect(screen.getByRole("status")).toHaveTextContent(
      "Choose a model to start mapping.",
    );
  });

  it("lists the try-now stages only while mapping", () => {
    const { setPredicting } = renderSidebar();
    expect(
      screen.queryByRole("list", { name: "Mapping progress" }),
    ).not.toBeInTheDocument();

    setPredicting(true);
    const stages = screen.getAllByRole("listitem");
    expect(stages.map((stage) => stage.textContent)).toEqual([
      "Starting the model",
      "Fetching building footprints",
    ]);
    expect(stages[0].querySelector("svg")).not.toBeNull();
    expect(stages[1].querySelector("sl-spinner")).not.toBeNull();
  });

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
    fireEvent.click(screen.getByRole("button", { name: /Advanced settings/ }));
    expect(screen.getByTestId("sheet")).toHaveAttribute("data-open", "true");
    typeZoom("17");
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));
    expect(onApplyAdvancedSettings).toHaveBeenCalledWith({
      resolution: 17,
      params: {},
    });
    expect(screen.getByTestId("sheet")).toHaveAttribute("data-open", "false");
  });

  it("offers an exact confidence for a model whose only setting is confidence", () => {
    screenSize.isSmallViewport = true;
    renderSidebar({
      inferenceParams: [
        {
          key: "confidence_threshold",
          value: 0.5,
          spec: {
            key: "confidence_threshold",
            type: "float",
            default: 0.5,
            min: 0,
            max: 1,
            description: "Confidence",
          },
        },
      ],
    });
    fireEvent.click(screen.getByRole("button", { name: /Advanced settings/ }));
    expect(screen.getByTestId("sheet")).toHaveTextContent(/confidence/i);
  });

  it("drops an unapplied edit when the phone sheet is dismissed", () => {
    screenSize.isSmallViewport = true;
    renderSidebar();
    fireEvent.click(screen.getByRole("button", { name: /Advanced settings/ }));
    typeZoom("17");
    fireEvent.click(screen.getByRole("button", { name: "Dismiss sheet" }));
    expect(zoomBox()).toHaveValue("19");
  });
});

const modelWithZoom = (zoom: {
  recommended: number;
  min: number;
  max: number;
}) =>
  ({
    id: "damage",
    properties: {
      "fair:preview": {
        center: [85.15, 27.93],
        zoom,
        imagery: { url: "https://example.com/{z}/{x}/{y}.png" },
      },
      keywords: ["building", "polygon"],
    },
  }) as unknown as BaseModelStacItem;

const presets = (group: "Resolution" | "Confidence") =>
  within(screen.getByRole("group", { name: group }));

describe("TryFairSidebar Parameters", () => {
  afterEach(() => {
    cleanup();
    params.mappingMode = "advanced";
  });

  it("sets the confidence threshold from its preset", () => {
    const { onParamChange } = renderSidebar({
      paramValues: { confidence_threshold: 0.5 },
    });
    fireEvent.click(
      presets("Confidence").getByRole("button", { name: "High" }),
    );
    expect(onParamChange).toHaveBeenCalledWith("confidence_threshold", 0.75);
    expect(
      presets("Confidence").getByRole("button", { name: "Mid" }),
    ).toHaveAttribute("aria-pressed", "true");
  });

  it.each([
    [0.08, "Low"],
    [0.375, "Mid"],
    [0.62, "Mid"],
    [0.625, "High"],
    [0.7, "High"],
  ])(
    "selects the preset that confidence %s falls under: %s",
    (threshold, name) => {
      params.mappingMode = "basic";
      renderSidebar({ paramValues: { confidence_threshold: threshold } });
      const pressed = presets("Confidence")
        .getAllByRole("button")
        .filter((button) => button.getAttribute("aria-pressed") === "true");
      expect(pressed.map((button) => button.textContent)).toEqual([name]);
    },
  );

  it.each([
    [{ recommended: 18, min: 17, max: 19 }, ["Low", "Mid"], ["High"]],
    [{ recommended: 20, min: 19, max: 21 }, ["Mid", "High"], ["Low"]],
  ])(
    "disables the resolution presets outside zoom range %o",
    (zoom, enabled, disabled) => {
      const { onResolutionChange } = renderSidebar({
        selectedModel: modelWithZoom(zoom),
      });
      for (const name of enabled) {
        const button = presets("Resolution").getByRole("button", { name });
        expect(button).toBeEnabled();
        expect(button).not.toHaveAttribute("aria-disabled");
      }
      fireEvent.click(
        presets("Resolution").getByRole("button", { name: enabled[0] }),
      );
      expect(onResolutionChange).toHaveBeenCalledExactlyOnceWith(
        enabled[0].toLowerCase(),
      );
      onResolutionChange.mockClear();
      for (const name of disabled) {
        const button = presets("Resolution").getByRole("button", { name });
        expect(button).toHaveAttribute("aria-disabled", "true");
        fireEvent.click(button);
      }
      expect(onResolutionChange).not.toHaveBeenCalled();
      expect(
        screen.getByText(
          `Not available: this model reads zoom ${zoom.min} to ${zoom.max}.`,
          {
            selector: "span",
          },
        ),
      ).toBeInTheDocument();
    },
  );

  it.each([
    [{ recommended: 18, min: 17, max: 19 }, true],
    [{ recommended: 19, min: 17, max: 21 }, false],
  ])(
    "names the model's zoom range when %o disables a preset: %s",
    (zoom, named) => {
      renderSidebar({ selectedModel: modelWithZoom(zoom) });
      expect(
        screen.queryByText(/slower\. This model reads zoom \d+ to \d+\./) !==
          null,
      ).toBe(named);
    },
  );

  it("explains each control behind an info button", () => {
    params.mappingMode = "basic";
    renderSidebar();
    for (const label of ["Parameters", "Resolution", "Confidence"]) {
      expect(
        screen.getByRole("button", { name: `About ${label}` }),
      ).toBeInTheDocument();
    }
  });

  it("names the icon-only reset button", () => {
    renderSidebar();
    expect(
      screen.getByRole("button", { name: "Reset Parameters" }),
    ).toBeInTheDocument();
  });

  it("shows the zoom and threshold in Advanced mode only", () => {
    renderSidebar({ paramValues: { confidence_threshold: 0.62 } });
    expect(screen.getByRole("button", { name: "Zoom 19" })).toBeInTheDocument();
    expect(screen.getByText("0.62")).toBeInTheDocument();
    cleanup();
    params.mappingMode = "basic";
    renderSidebar({ paramValues: { confidence_threshold: 0.62 } });
    expect(screen.queryByRole("button", { name: "Zoom 19" })).toBeNull();
    expect(screen.queryByText("0.62")).toBeNull();
  });
});

describe("TryFairSidebar imagery input", () => {
  afterEach(() => {
    cleanup();
    params.mappingMode = "advanced";
  });

  it.each([
    ["basic", "Imagery", "Change imagery: Freetown drone, OpenAerialMap"],
    [
      "advanced",
      "Model input",
      "Change model input: Freetown drone, OpenAerialMap",
    ],
  ])("opens the imagery from the %s row labelled %s", (mode, label, name) => {
    params.mappingMode = mode;
    const { onChangeModelInput } = renderSidebar();
    expect(screen.getByText(label)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name }));
    expect(onChangeModelInput).toHaveBeenCalledOnce();
  });
});

describe("TryFairSidebar Map output", () => {
  afterEach(cleanup);

  it("shows each icon-only output's name in a visible tooltip", () => {
    renderSidebar();
    for (const label of ["Points", "Polygons", "Clusters"]) {
      const button = screen.getByRole("button", { name: label });
      expect(button.closest("sl-tooltip")).toHaveTextContent(label);
    }
  });
});

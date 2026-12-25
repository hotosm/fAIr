import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  StartMappingTour,
  StartTourButton,
} from "@/features/try-fair/components/start-mapping-tour";
import {
  type TourPath,
  useTourStore,
} from "@/features/try-fair/utils/tour-store";

const props = {
  ready: true,
  isAdvanced: false,
  isAuthenticated: true,
  isSmallViewport: false,
  canMark: true,
  canValidate: true,
  map: null,
  predictions: null,
  modelSelected: false,
  hasImagery: false,
  setupImageryChosen: false,
  setupApplied: false,
  hasResults: false,
  hasMarks: false,
  isPredicting: false,
};

beforeEach(() => {
  localStorage.clear();
  useTourStore.setState({ welcomed: false, step: null, path: "samples" });
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
});
afterEach(() => {
  cleanup();
  document.querySelector('[data-tour="map"]')?.remove();
  document.querySelector("sl-dialog")?.remove();
  document.querySelector("sl-dropdown")?.remove();
  Reflect.deleteProperty(document, "elementFromPoint");
  vi.unstubAllGlobals();
});

const openStep = (step: number, path: TourPath = "samples") =>
  act(() => useTourStore.setState({ welcomed: true, step, path }));

const openPickerWithSample = () => {
  const dialog = document.createElement("sl-dialog");
  dialog.setAttribute("open", "");
  const sample = document.createElement("div");
  sample.dataset.tour = "sample";
  sample.getBoundingClientRect = () =>
    ({ x: 100, y: 100, width: 200, height: 80 }) as DOMRect;
  dialog.append(sample);
  document.body.append(dialog);
  document.elementFromPoint = () => sample;
  return dialog;
};

describe("StartMappingTour", () => {
  it("offers the tour once the models are loaded", () => {
    const { rerender } = render(<StartMappingTour {...props} ready={false} />);
    expect(screen.queryByRole("dialog")).toBeNull();
    rerender(<StartMappingTour {...props} />);
    expect(
      screen.getByRole("dialog", { name: "Map your first area with fAIr" }),
    ).toBeInTheDocument();
  });

  it("lets the user explore on their own, and doesn't offer again", () => {
    render(<StartMappingTour {...props} />);
    fireEvent.click(screen.getByRole("button", { name: "Explore on my own" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(useTourStore.getState().welcomed).toBe(true);
  });

  it("keeps Tab inside the offer, between its two buttons", () => {
    render(<StartMappingTour {...props} />);
    const show = screen.getByRole("button", { name: "Show me how" });
    const explore = screen.getByRole("button", { name: "Explore on my own" });
    show.focus();
    fireEvent.keyDown(show, { key: "Tab" });
    expect(explore).toHaveFocus();
    fireEvent.keyDown(explore, { key: "Tab", shiftKey: true });
    expect(show).toHaveFocus();
  });

  it("focuses the offer itself on open, then Tab reaches its buttons", () => {
    render(<StartMappingTour {...props} />);
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveFocus();
    fireEvent.keyDown(dialog, { key: "Tab", shiftKey: true });
    expect(screen.getByRole("button", { name: "Show me how" })).toHaveFocus();
  });

  it("keeps focus inside the offer when its text is clicked", () => {
    render(<StartMappingTour {...props} />);
    expect(
      fireEvent.mouseDown(screen.getByText("Map your first area with fAIr")),
    ).toBe(false);
    expect(
      fireEvent.mouseDown(screen.getByRole("button", { name: "Show me how" })),
    ).toBe(true);
  });

  it("cancels Escape for the offer only, not during the tour", () => {
    render(<StartMappingTour {...props} />);
    expect(fireEvent.keyDown(window, { key: "Escape" })).toBe(false);
    openStep(0);
    expect(fireEvent.keyDown(window, { key: "Escape" })).toBe(true);
  });

  it("closes the offer on Escape without passing the key on", () => {
    const onWindowEscape = vi.fn();
    window.addEventListener("keydown", onWindowEscape);
    render(<StartMappingTour {...props} />);
    const notCancelled = fireEvent.keyDown(
      screen.getByRole("button", { name: "Show me how" }),
      { key: "Escape" },
    );
    window.removeEventListener("keydown", onWindowEscape);
    expect(notCancelled).toBe(false);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(useTourStore.getState().welcomed).toBe(true);
    expect(onWindowEscape).not.toHaveBeenCalled();
  });

  it("tells only Basic users they don't need their own imagery", () => {
    const { rerender } = render(<StartMappingTour {...props} />);
    const welcome = () =>
      document.getElementById("start-mapping-tour-welcome-body")?.textContent;
    expect(welcome()).toMatch(/finds\. You don't need your own imagery\.$/);
    rerender(<StartMappingTour {...props} isAdvanced />);
    expect(welcome()).toMatch(/see what it finds\.$/);
  });

  it("puts the card inside the open picker, where keyboard users can reach it", () => {
    const dialog = openPickerWithSample();
    render(<StartMappingTour {...props} modelSelected />);
    openStep(0);
    const card = screen.getByRole("dialog", { name: "Start with a sample" });
    expect(dialog.contains(card)).toBe(true);
    expect(card).toHaveFocus();
    const trap = vi.fn();
    document.addEventListener("keydown", trap);
    fireEvent.keyDown(card, { key: "Tab" });
    expect(screen.getByRole("button", { name: "Close tour" })).toHaveFocus();
    card.focus();
    fireEvent.keyDown(card, { key: "Tab", shiftKey: true });
    expect(screen.getByRole("button", { name: "Next" })).toHaveFocus();
    document.removeEventListener("keydown", trap);
    expect(trap).not.toHaveBeenCalled();
  });

  it("focuses the card when it shows inside a dialog after its control appears", async () => {
    const dialog = document.createElement("sl-dialog");
    dialog.setAttribute("open", "");
    document.body.append(dialog);
    render(<StartMappingTour {...props} />);
    openStep(0);
    expect(screen.queryByRole("dialog")).toBeNull();
    const sample = document.createElement("div");
    sample.dataset.tour = "sample";
    sample.getBoundingClientRect = () =>
      ({ x: 100, y: 100, width: 200, height: 80 }) as DOMRect;
    dialog.append(sample);
    document.elementFromPoint = () => sample;
    const card = await screen.findByRole("dialog", {
      name: "Start with a sample",
    });
    await waitFor(() => expect(card).toHaveFocus());
  });

  it("focuses the card when it shows inside a dialog that holds focus itself", async () => {
    const dialog = document.createElement("sl-dialog");
    dialog.setAttribute("open", "");
    dialog.tabIndex = -1;
    document.body.append(dialog);
    render(<StartMappingTour {...props} />);
    openStep(0);
    dialog.focus();
    const sample = document.createElement("div");
    sample.dataset.tour = "sample";
    sample.getBoundingClientRect = () =>
      ({ x: 100, y: 100, width: 200, height: 80 }) as DOMRect;
    dialog.append(sample);
    document.elementFromPoint = () => sample;
    const card = await screen.findByRole("dialog", {
      name: "Start with a sample",
    });
    await waitFor(() => expect(card).toHaveFocus());
  });

  it("leaves focus alone when a dialog closes and the card returns to the page", async () => {
    const outside = document.createElement("button");
    document.body.append(outside);
    const dialog = document.createElement("sl-dialog");
    dialog.setAttribute("open", "");
    document.body.append(dialog);
    render(<StartMappingTour {...props} />);
    openStep(1);
    outside.focus();
    dialog.removeAttribute("open");
    await screen.findByRole("dialog", { name: "Run the model" });
    expect(outside).toHaveFocus();
    outside.remove();
  });

  it("points the Advanced tour at the first model card while the picker is open", () => {
    const dialog = openPickerWithSample();
    render(<StartMappingTour {...props} isAdvanced />);
    openStep(0, "advanced");
    const card = screen.getByRole("dialog", { name: "Start with a model" });
    expect(dialog.contains(card)).toBe(true);
  });

  it("offers no Back from running the model on the Setup path, since Apply closed the picker", () => {
    render(<StartMappingTour {...props} />);
    openStep(3, "setup");
    expect(
      screen.getByRole("dialog", { name: "Run the model" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Back" })).toBeNull();
    openStep(1, "samples");
    expect(screen.getByRole("button", { name: "Back" })).toBeInTheDocument();
  });

  it("hides the card while another dialog is over its control", async () => {
    const map = document.createElement("div");
    map.dataset.tour = "map";
    const button = document.createElement("sl-button");
    button.getBoundingClientRect = () =>
      ({ x: 20, y: 20, width: 80, height: 40 }) as DOMRect;
    map.append(button);
    document.body.append(map);
    const dialog = document.createElement("sl-dialog");
    dialog.setAttribute("open", "");
    document.body.append(dialog);
    document.elementFromPoint = () => dialog;
    render(<StartMappingTour {...props} />);
    openStep(1);
    expect(screen.queryByRole("dialog", { name: "Run the model" })).toBeNull();
    document.elementFromPoint = () => button;
    expect(
      await screen.findByRole("dialog", { name: "Run the model" }),
    ).toBeInTheDocument();
  });

  it("hides the card while a list is open, so it doesn't cover the choices", async () => {
    const dropdown = document.createElement("sl-dropdown");
    dropdown.setAttribute("open", "");
    document.body.append(dropdown);
    render(<StartMappingTour {...props} />);
    openStep(1);
    expect(screen.queryByRole("dialog", { name: "Run the model" })).toBeNull();
    dropdown.removeAttribute("open");
    expect(
      await screen.findByRole("dialog", { name: "Run the model" }),
    ).toBeInTheDocument();
  });

  it("leaves focus on a list's button in the picker when the list closes", async () => {
    const dialog = openPickerWithSample();
    const trigger = document.createElement("button");
    dialog.append(trigger);
    const dropdown = document.createElement("sl-dropdown");
    dropdown.setAttribute("open", "");
    dialog.append(dropdown);
    render(<StartMappingTour {...props} />);
    openStep(0);
    trigger.focus();
    dropdown.removeAttribute("open");
    await screen.findByRole("dialog", { name: "Start with a sample" });
    expect(trigger).toHaveFocus();
  });

  it("hides the card while a dialog covers its control, and shows it again after", async () => {
    const dialog = document.createElement("sl-dialog");
    dialog.setAttribute("open", "");
    document.body.append(dialog);
    render(<StartMappingTour {...props} />);
    openStep(1);
    expect(screen.queryByRole("dialog", { name: "Run the model" })).toBeNull();
    dialog.removeAttribute("open");
    expect(
      await screen.findByRole("dialog", { name: "Run the model" }),
    ).toBeInTheDocument();
  });

  it("starts on choosing what to map and asks the user to do it", () => {
    render(<StartMappingTour {...props} />);
    fireEvent.click(screen.getByRole("button", { name: "Show me how" }));
    expect(
      screen.getByRole("dialog", { name: "Start with a sample" }),
    ).toBeInTheDocument();
    expect(screen.getByText("1 of 4")).toBeInTheDocument();
    expect(screen.getByText("Select a sample")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Next" })).toBeNull();
  });

  it("offers Next when the step is already done", () => {
    openStep(0);
    render(<StartMappingTour {...props} modelSelected />);
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(
      screen.getByRole("dialog", { name: "Run the model" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "fAIr looks for features inside the outlined box and shows them on the map. This can take some time.",
      ),
    ).toBeInTheDocument();
  });

  it("starts the tour from How it works, even after the offer was declined", () => {
    useTourStore.setState({ welcomed: true, step: null });
    render(<StartTourButton path="samples" />);
    fireEvent.click(screen.getByRole("button", { name: "How it works" }));
    expect(useTourStore.getState().step).toBe(0);
  });

  it("walks the Setup tab: feature, imagery, Apply, then the map", () => {
    render(<StartTourButton path="setup" />);
    fireEvent.click(screen.getByRole("button", { name: "How it works" }));
    const { rerender } = render(<StartMappingTour {...props} />);
    expect(screen.getByText("1 of 6")).toBeInTheDocument();
    expect(screen.getByText("Choose what to map")).toBeInTheDocument();
    openStep(1, "setup");
    rerender(<StartMappingTour {...props} />);
    expect(screen.getByText("Choose imagery")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Next" })).toBeNull();
    rerender(<StartMappingTour {...props} setupImageryChosen />);
    expect(screen.getByRole("button", { name: "Next" })).toBeInTheDocument();
    openStep(2, "setup");
    rerender(<StartMappingTour {...props} />);
    expect(screen.getByText("Select Apply")).toBeInTheDocument();
    // Own imagery already applied: Apply is disabled, so Next moves on.
    rerender(<StartMappingTour {...props} setupApplied />);
    expect(screen.getByRole("button", { name: "Next" })).toBeInTheDocument();
    openStep(3, "setup");
    rerender(<StartMappingTour {...props} />);
    expect(screen.getByText("Run the model")).toBeInTheDocument();
  });

  it("asks for imagery after the model on the Advanced path", () => {
    openStep(1, "advanced");
    const { rerender } = render(<StartMappingTour {...props} modelSelected />);
    expect(screen.getByText("2 of 5")).toBeInTheDocument();
    expect(screen.getByText("Choose imagery")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Next" })).toBeNull();
    rerender(<StartMappingTour {...props} modelSelected hasImagery />);
    expect(screen.getByRole("button", { name: "Next" })).toBeInTheDocument();
  });

  it("says the model is running instead of asking for the Map button again", () => {
    openStep(1);
    render(<StartMappingTour {...props} isPredicting />);
    expect(screen.getByText("Running the model")).toBeInTheDocument();
    expect(screen.queryByText("Select the Map button")).toBeNull();
  });

  it("highlights the control the step points at", () => {
    const map = document.createElement("div");
    map.dataset.tour = "map";
    const button = document.createElement("sl-button");
    button.getBoundingClientRect = () =>
      ({ x: 200, y: 100, width: 80, height: 40 }) as DOMRect;
    map.appendChild(button);
    document.body.appendChild(map);
    openStep(1);
    render(<StartMappingTour {...props} />);
    const ring = document.querySelector<HTMLElement>("[aria-hidden].fixed");
    expect(ring?.style.left).toBe("194px");
    expect(ring?.style.width).toBe("92px");
  });

  it("says so when the run found nothing, and offers Next", () => {
    openStep(2);
    render(
      <StartMappingTour
        {...props}
        predictions={{ type: "FeatureCollection", features: [] }}
      />,
    );
    expect(
      screen.getByRole("dialog", { name: "Nothing found this time" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Next" })).toBeInTheDocument();
  });

  it("leaves Escape to an open dialog", () => {
    openStep(0);
    render(<StartMappingTour {...props} />);
    const dialog = document.createElement("sl-dialog");
    dialog.setAttribute("open", "");
    document.body.appendChild(dialog);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(useTourStore.getState().step).toBe(0);
    dialog.remove();
  });

  it("asks signed-in users to validate a feature, without Next until they do", () => {
    openStep(2);
    const { rerender } = render(<StartMappingTour {...props} />);
    expect(
      screen.getByRole("dialog", { name: "Validate the results" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Select a feature, then mark it valid or invalid."),
    ).toBeInTheDocument();
    expect(screen.getByText("Validate a feature")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Next" })).toBeNull();
    rerender(<StartMappingTour {...props} hasMarks />);
    expect(screen.getByRole("button", { name: "Next" })).toBeInTheDocument();
  });

  it("points signed-out users at Log in to validate the results", () => {
    const signIn = document.createElement("button");
    signIn.dataset.tour = "larger-area";
    signIn.getBoundingClientRect = () =>
      ({ x: 300, y: 20, width: 70, height: 32 }) as DOMRect;
    document.body.appendChild(signIn);
    openStep(2);
    render(
      <StartMappingTour {...props} isAuthenticated={false} canMark={false} />,
    );
    expect(
      screen.getByRole("dialog", { name: "Validate the results" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Log in to validate the results."),
    ).toBeInTheDocument();
    const ring = document.querySelector<HTMLElement>("[aria-hidden].fixed");
    expect(ring?.style.left).toBe("294px");
    expect(screen.getByRole("button", { name: "Next" })).toBeInTheDocument();
    signIn.remove();
  });

  it("points signed-out phone users at Menu to validate the results", () => {
    const menu = document.createElement("button");
    menu.dataset.tour = "menu";
    menu.getBoundingClientRect = () =>
      ({ x: 40, y: 700, width: 60, height: 32 }) as DOMRect;
    document.body.appendChild(menu);
    openStep(2);
    render(
      <StartMappingTour
        {...props}
        isAuthenticated={false}
        canMark={false}
        isSmallViewport
      />,
    );
    expect(
      screen.getByRole("dialog", { name: "Validate the results" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "Log in to validate the results. Open Menu, then select Request larger area.",
      ),
    ).toBeInTheDocument();
    const ring = document.querySelector<HTMLElement>("[aria-hidden].fixed");
    expect(ring?.style.left).toBe("34px");
    menu.remove();
  });

  it("asks for a download when the model's features can't be validated", () => {
    openStep(2);
    render(
      <StartMappingTour
        {...props}
        isAuthenticated={false}
        canMark={false}
        canValidate={false}
      />,
    );
    expect(
      screen.getByRole("dialog", { name: "Download the results" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Select Download results to save them."),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Next" })).toBeInTheDocument();
  });

  it("ends on mapping a larger area, with Back and Done", () => {
    openStep(3);
    render(<StartMappingTour {...props} />);
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(useTourStore.getState().step).toBe(2);
    act(() => useTourStore.getState().next());
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("tells phone users where the action is", () => {
    openStep(3);
    render(<StartMappingTour {...props} isSmallViewport />);
    expect(
      screen.getByText(
        /^Open Menu, then select Request larger area and send a request\./,
      ),
    ).toBeInTheDocument();
  });

  it("closes from the X and from Escape", () => {
    openStep(1);
    render(<StartMappingTour {...props} />);
    fireEvent.click(screen.getByRole("button", { name: "Close tour" }));
    expect(useTourStore.getState().step).toBeNull();
    openStep(1);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(useTourStore.getState().step).toBeNull();
  });
});

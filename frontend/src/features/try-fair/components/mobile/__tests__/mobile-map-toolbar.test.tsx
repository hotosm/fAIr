import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import type SlDropdown from "@shoelace-style/shoelace/dist/components/dropdown/dropdown.js";
import { MobileMapToolbar } from "@/features/try-fair/components/mobile/mobile-map-toolbar";

const actions = vi.hoisted(() => ({
  isAuthenticated: true,
  hasPredictions: false,
  showPredictionHistory: false,
  downloadResults: vi.fn(),
  mapLargeArea: vi.fn(),
  share: vi.fn(),
  togglePredictionHistory: vi.fn(),
}));
vi.mock("@/features/try-fair/hooks/use-try-fair-actions", () => ({
  useTryFairActions: () => actions,
}));
vi.mock("@/features/try-fair/components/mapping-mode", () => ({
  default: () => <div>Mode switch</div>,
}));

beforeEach(() => {
  vi.clearAllMocks();
  actions.isAuthenticated = true;
  actions.hasPredictions = false;
});

afterEach(cleanup);

// jsdom lacks the Web Animations API that Shoelace uses when the menu opens and closes.
beforeAll(() => {
  Element.prototype.getAnimations = () => [];
  Element.prototype.animate = () =>
    ({
      addEventListener: (type: string, done: () => void) =>
        type === "finish" && done(),
    }) as unknown as Animation;
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
});
afterAll(() => {
  delete (Element.prototype as Partial<Element>).getAnimations;
  delete (Element.prototype as Partial<Element>).animate;
  vi.unstubAllGlobals();
});

describe("MobileMapToolbar", () => {
  it("shows the mode switch and the Menu chip", () => {
    render(<MobileMapToolbar />);
    expect(screen.getByText("Mode switch")).toBeInTheDocument();
    expect(screen.getByText("Menu")).toBeInTheDocument();
  });

  it.each([
    ["Request larger area", "mapLargeArea"],
    ["Share", "share"],
    ["Recent runs", "togglePredictionHistory"],
  ] as const)("runs %s from the menu", (label, action) => {
    render(<MobileMapToolbar />);
    fireEvent.click(screen.getByRole("button", { name: label }));
    expect(actions[action]).toHaveBeenCalledOnce();
  });

  it("moves focus to the Menu button when an item opens something", () => {
    render(<MobileMapToolbar />);
    const menu = screen.getByRole("button", { name: "Menu" });
    fireEvent.click(screen.getByRole("button", { name: "Recent runs" }));
    expect(menu).toHaveFocus();
    expect(actions.togglePredictionHistory).toHaveBeenCalledOnce();
  });

  it("returns focus to the Menu button when Escape closes the open menu", async () => {
    const { container } = render(<MobileMapToolbar />);
    const dropdown = container.querySelector("sl-dropdown") as SlDropdown;
    dropdown.open = true;
    await dropdown.updateComplete;
    const menu = screen.getByRole("button", { name: "Menu" });
    const item = screen.getByRole("button", { name: "Share" });
    item.focus();
    fireEvent.keyDown(item, { key: "Escape" });
    expect(menu).toHaveFocus();
  });

  it("tells assistive technology the Menu opens a popup and starts closed", () => {
    render(<MobileMapToolbar />);
    const menu = screen.getByRole("button", { name: "Menu" });
    expect(menu).toHaveAttribute("aria-haspopup", "true");
    expect(menu).toHaveAttribute("aria-expanded", "false");
  });

  it("offers Log in in place of Request larger area when signed out", () => {
    actions.isAuthenticated = false;
    render(<MobileMapToolbar />);
    expect(
      screen.queryByRole("button", { name: "Request larger area" }),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Log in" }));
    expect(actions.mapLargeArea).toHaveBeenCalledOnce();
  });

  it("leaves changing the imagery to the sidebar's imagery row", () => {
    render(<MobileMapToolbar />);
    expect(
      screen.queryByRole("button", { name: "Change imagery" }),
    ).not.toBeInTheDocument();
  });

  it("only allows downloading once there are results", () => {
    const { rerender } = render(<MobileMapToolbar />);
    expect(
      screen.getByRole("button", { name: "Download results" }),
    ).toBeDisabled();

    actions.hasPredictions = true;
    rerender(<MobileMapToolbar />);
    fireEvent.click(screen.getByRole("button", { name: "Download results" }));
    expect(actions.downloadResults).toHaveBeenCalledOnce();
  });
});

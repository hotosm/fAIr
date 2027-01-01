import type { ComponentProps } from "react";
import { Drawer } from "@/components/ui/drawer";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  appendPrediction,
  getSavedPrediction,
  getHistoryUrlParams,
  limitProjectHistory,
  restorePredictionHistory,
  savableHistory,
  canCompare,
  keepHistoryInTab,
  readHistoryKeptInTab,
  clearHistoryKeptInTab,
} from "@/features/try-fair/utils/prediction-history";
import { PredictionHistoryPanel } from "@/features/try-fair/components/prediction-history-panel";
import type {
  PredictionHistoryEntry,
  SavedUserState,
} from "@/features/try-fair/api/user-state";
import { ModelType, TryFairMapOutputType, TryFairResolution } from "@/enums";

vi.mock("@/components/ui/drawer", () => ({
  Drawer: ({
    open,
    setOpen,
    label,
    children,
    placement,
  }: ComponentProps<typeof Drawer>) =>
    open ? (
      <div role="dialog" aria-label={label} data-placement={placement}>
        <button onClick={() => setOpen(false)}>Close history</button>
        {children}
      </div>
    ) : null,
}));

export const historyEntry = (id: string): PredictionHistoryEntry => ({
  id,
  created_at: `2026-10-20T12:0${id}:00Z`,
  snapshot: {
    type: "mapping",
    name: `Run ${id}`,
    category: "buildings",
    model: { id: `model-${id}`, title: `Model ${id}` },
    imagery: {
      name: `Imagery ${id}`,
      url: `https://example.com/${id}/{z}/{x}/{y}.png`,
    },
    bbox: [0, 0, 1, 1],
    zoom: 19,
    params: { confidence_threshold: Number(id) / 10 },
    url_params: {
      model: `model-${id}`,
      selectedModelId: null,
      output: TryFairMapOutputType.POLYGON,
      resolution: TryFairResolution.LOW,
      confidence: Number(id) / 10,
      feature: "buildings",
      mode: ModelType.DEMO,
      mappingMode: "basic",
      imagery: null,
      imageryType: null,
      oamItem: null,
      inputImagery: null,
      inputSources: null,
      chooseLocation: false,
      params: null,
      area: null,
    },
    prediction_result: {
      predictions: { type: "FeatureCollection", features: [] },
      bbox: [0, 0, 1, 1],
      gridZoom: 19,
      modelId: `model-${id}`,
      imageUri: `https://example.com/${id}/{z}/{x}/{y}.png`,
      resolution: TryFairResolution.LOW,
      params: { confidence_threshold: Number(id) / 10 },
    },
  },
});

afterEach(cleanup);

describe("project prediction history", () => {
  it("retains all five complete snapshots, then replaces the oldest on run six", () => {
    let history: PredictionHistoryEntry[] = [];
    for (let i = 1; i <= 5; i++)
      history = appendPrediction(history, historyEntry(String(i)), 5);
    expect(history).toEqual(
      [1, 2, 3, 4, 5].map((id) => historyEntry(String(id))),
    );
    const original = history;
    history = appendPrediction(history, historyEntry("6"), 5);
    expect(history.map((entry) => entry.id)).toEqual(["2", "3", "4", "5", "6"]);
    expect(original[0].snapshot.params).toEqual({ confidence_threshold: 0.1 });
    expect(history[0].snapshot.imagery.url).toContain("/2/");
  });

  it("restores exact inference parameters without locking the confidence slider", () => {
    const entry = historyEntry("1");
    entry.snapshot.url_params.confidence = 0.1234;
    entry.snapshot.prediction_result.params = {
      confidence_threshold: 0.12,
      simplify_m: 2,
    };
    const restored = getHistoryUrlParams(
      entry.snapshot.url_params,
      entry.snapshot.prediction_result.params,
      19,
    );
    expect(restored.confidence).toBe(0.12);
    expect(restored.params).toEqual({ simplify_m: 2 });
  });

  it("clears input imagery when restoring an entry saved without it", () => {
    const { inputImagery: _, ...withoutInputImagery } =
      historyEntry("1").snapshot.url_params;
    const restored = getHistoryUrlParams(
      withoutInputImagery as typeof withoutInputImagery & {
        inputImagery: null;
      },
      {},
      19,
    );
    expect(restored).toHaveProperty("inputImagery", null);
  });

  it("clears input sources when restoring an entry saved without them", () => {
    const { inputSources: _, ...withoutInputSources } =
      historyEntry("1").snapshot.url_params;
    const restored = getHistoryUrlParams(
      withoutInputSources as typeof withoutInputSources & {
        inputSources: null;
      },
      {},
      19,
    );
    expect(restored).toHaveProperty("inputSources", null);
  });

  it.each([
    [20, "high"],
    [17, "17"],
  ])("restores an entry run at zoom %s as resolution %s", (zoom, expected) => {
    const entry = historyEntry("1");
    entry.snapshot.url_params.resolution = "low";
    expect(
      getHistoryUrlParams(entry.snapshot.url_params, {}, zoom),
    ).toHaveProperty("resolution", expected);
  });

  it("honors another configured capacity", () => {
    expect(
      appendPrediction(
        [historyEntry("1"), historyEntry("2")],
        historyEntry("3"),
        2,
      ).map((entry) => entry.id),
    ).toEqual(["2", "3"]);
    expect(appendPrediction([historyEntry("1")], historyEntry("2"), 1)).toEqual(
      [historyEntry("2")],
    );
  });

  it("restores history and exactly one selected result after a JSON round trip", () => {
    const project: SavedUserState = {
      pid: 4,
      timestamp: "2026-10-20T12:00:00Z",
      state: {
        ...historyEntry("2").snapshot,
        prediction_result: undefined,
        prediction_history: [historyEntry("1"), historyEntry("2")],
        active_prediction_id: "1",
      },
    };
    const saved = JSON.parse(JSON.stringify(project)) as SavedUserState;
    expect(restorePredictionHistory(saved, 5)).toEqual(
      project.state.prediction_history,
    );
    expect(getSavedPrediction(saved)).toEqual(
      historyEntry("1").snapshot.prediction_result,
    );
    saved.state.active_prediction_id = null;
    expect(getSavedPrediction(saved)).toBeNull();
    expect(restorePredictionHistory(saved, 5)).toHaveLength(2);
  });

  it("restores the newest retained run when an admin lowers the limit below the active run", () => {
    const project: SavedUserState = {
      pid: 4,
      timestamp: "2026-10-20T12:00:00Z",
      state: {
        ...historyEntry("1").snapshot,
        prediction_history: [
          historyEntry("1"),
          historyEntry("2"),
          historyEntry("3"),
        ],
        active_prediction_id: "1",
      },
    };
    const limited = limitProjectHistory(project, 2);
    expect(limited.state.prediction_history?.map((entry) => entry.id)).toEqual([
      "2",
      "3",
    ]);
    expect(limited.state.active_prediction_id).toBe("3");
    expect(limited.state.model.id).toBe("model-3");
    expect(getSavedPrediction(limited)).toEqual(
      historyEntry("3").snapshot.prediction_result,
    );
    expect(project.state.prediction_history).toHaveLength(3);
  });

  it("migrates a legacy single-result project without losing its result", () => {
    const project: SavedUserState = {
      pid: 8,
      timestamp: "2026-10-20T12:00:00Z",
      state: historyEntry("1").snapshot,
    };
    const restored = restorePredictionHistory(project, 5);
    expect(restored).toHaveLength(1);
    expect(restored[0].snapshot).toEqual(project.state);
    expect(getSavedPrediction(project)).toEqual(
      project.state.prediction_result,
    );
    expect(restorePredictionHistory(undefined, 5)).toEqual([]);
  });
});

const withFeatures = (
  entry: PredictionHistoryEntry,
  count: number,
): PredictionHistoryEntry => {
  const result = entry.snapshot.prediction_result!;
  const feature: GeoJSON.Feature = {
    type: "Feature",
    geometry: { type: "Point", coordinates: [0, 0] },
    properties: { class: 1, confidence: 0.9 },
  };
  return {
    ...entry,
    snapshot: {
      ...entry.snapshot,
      prediction_result: {
        ...result,
        predictions: {
          type: "FeatureCollection",
          features: Array(count).fill(feature),
        },
      },
    },
  };
};

describe("saved prediction history", () => {
  it("keeps results within the size limit and leaves larger ones out", () => {
    const small = withFeatures(historyEntry("1"), 10);
    const large = withFeatures(historyEntry("2"), 5_000);
    const limit = JSON.stringify(small.snapshot.prediction_result).length;

    expect(savableHistory([small, large], limit)).toEqual([small]);
  });

  it("keeps a result exactly at the size limit", () => {
    const entry = withFeatures(historyEntry("1"), 10);
    const limit = JSON.stringify(entry.snapshot.prediction_result).length;

    expect(savableHistory([entry], limit)).toEqual([entry]);
    expect(savableHistory([entry], limit - 1)).toEqual([]);
  });
});

describe("prediction history panel", () => {
  it("shows newest first, highlights only the active run, and restores the clicked snapshot", () => {
    const onSelect = vi.fn();
    const onClose = vi.fn();
    const entries = [historyEntry("1"), historyEntry("2")];
    const view = render(
      <PredictionHistoryPanel
        open
        entries={entries}
        activeId="2"
        disabled={false}
        comparedId={null}
        onCompare={vi.fn()}
        onSelect={onSelect}
        onClose={onClose}
      />,
    );
    expect(
      screen.getAllByRole("listitem").map((item) => item.textContent),
    ).toEqual([
      expect.stringContaining("Run 2"),
      expect.stringContaining("Run 1"),
    ]);
    // Every run shows its time; the active one is marked by aria-current.
    expect(screen.queryByText("Current")).toBeNull();
    expect(
      screen
        .getAllByRole("button")
        .filter((button) => button.getAttribute("aria-current") === "true"),
    ).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: /Run 1/ }));
    expect(onSelect).toHaveBeenCalledWith(entries[0]);
    view.rerender(
      <PredictionHistoryPanel
        open
        entries={entries}
        activeId="1"
        disabled={false}
        comparedId={null}
        onCompare={vi.fn()}
        onSelect={onSelect}
        onClose={onClose}
      />,
    );
    expect(screen.getByRole("button", { name: /Run 1/ })).toHaveAttribute(
      "aria-current",
      "true",
    );
    expect(screen.getByRole("button", { name: /Run 2/ })).not.toHaveAttribute(
      "aria-current",
    );
    expect(entries.map((entry) => entry.id)).toEqual(["1", "2"]);
    fireEvent.keyDown(screen.getByRole("dialog", { name: "Recent runs" }), {
      key: "Escape",
    });
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("leaves the history open when Escape closes a dialog above it", () => {
    const onClose = vi.fn();
    render(
      <PredictionHistoryPanel
        open
        entries={[]}
        activeId={null}
        disabled={false}
        comparedId={null}
        onCompare={vi.fn()}
        onSelect={vi.fn()}
        onClose={onClose}
      />,
    );
    const dialog = document.body.appendChild(
      document.createElement("sl-dialog"),
    );
    const button = dialog.appendChild(document.createElement("button"));
    fireEvent.keyDown(button, { key: "Escape" });
    dialog.remove();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("closes after reopening a run on phones only, where the sheet covers the map", () => {
    const width = window.innerWidth;
    const onSelect = vi.fn();
    const onClose = vi.fn();
    const props = {
      open: true,
      entries: [historyEntry("1")],
      activeId: null,
      disabled: false,
      comparedId: null,
      onSelect,
      onCompare: vi.fn(),
      onClose,
    };
    try {
      window.innerWidth = 1440;
      const view = render(<PredictionHistoryPanel {...props} />);
      fireEvent.click(screen.getByRole("button", { name: /Run 1/ }));
      expect(onSelect).toHaveBeenCalledOnce();
      expect(onClose).not.toHaveBeenCalled();
      view.unmount();

      window.innerWidth = 390;
      render(<PredictionHistoryPanel {...props} />);
      fireEvent.click(screen.getByRole("button", { name: /Run 1/ }));
      expect(onSelect).toHaveBeenCalledTimes(2);
      expect(onClose).toHaveBeenCalledOnce();
    } finally {
      window.innerWidth = width;
    }
  });

  it("opens on the right and closes through the drawer", () => {
    const onClose = vi.fn();
    const props = {
      entries: [],
      activeId: null,
      disabled: false,
      comparedId: null,
      onSelect: vi.fn(),
      onCompare: vi.fn(),
      onClose,
    };
    const view = render(<PredictionHistoryPanel {...props} open={false} />);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    view.rerender(<PredictionHistoryPanel {...props} open />);
    expect(screen.getByRole("dialog")).toHaveAttribute("data-placement", "end");
    fireEvent.click(screen.getByRole("button", { name: "Close history" }));
    expect(onClose).toHaveBeenCalledOnce();
    view.rerender(<PredictionHistoryPanel {...props} open={false} />);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("prevents switching while inference is running and supports an empty history", () => {
    const onSelect = vi.fn();
    const view = render(
      <PredictionHistoryPanel
        open
        entries={[historyEntry("1")]}
        activeId={null}
        disabled
        comparedId={null}
        onCompare={vi.fn()}
        onSelect={onSelect}
        onClose={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /Run 1/ }));
    expect(onSelect).not.toHaveBeenCalled();
    view.rerender(
      <PredictionHistoryPanel
        open
        entries={[]}
        activeId={null}
        disabled={false}
        comparedId={null}
        onCompare={vi.fn()}
        onSelect={onSelect}
        onClose={vi.fn()}
      />,
    );
    expect(
      screen.getByText("You haven't run the model yet. Select Map to run it."),
    ).toBeInTheDocument();
  });
});

const inArea = (id: string, bbox: [number, number, number, number]) => {
  const entry = historyEntry(id);
  entry.snapshot.prediction_result.bbox = bbox;
  return entry;
};

describe("comparing two results", () => {
  it("allows another result of the same feature in an overlapping area, never the current one", () => {
    const current = inArea("2", [85.51, 27.64, 85.52, 27.65]);
    expect(
      canCompare(inArea("1", [85.515, 27.645, 85.53, 27.66]), current),
    ).toBe(true);
    expect(canCompare(current, current)).toBe(false);
    expect(
      canCompare(inArea("1", [85.51, 27.64, 85.52, 27.65]), undefined),
    ).toBe(false);
  });

  it("refuses a result from another area", () => {
    const current = inArea("2", [85.51, 27.64, 85.52, 27.65]);
    expect(canCompare(inArea("1", [-13.3, 8.49, -13.29, 8.5]), current)).toBe(
      false,
    );
    expect(canCompare(inArea("1", [85.52, 27.64, 85.53, 27.65]), current)).toBe(
      false,
    );
  });

  it("refuses a result of another feature in the same area", () => {
    const current = inArea("2", [85.51, 27.64, 85.52, 27.65]);
    const trees = inArea("1", [85.51, 27.64, 85.52, 27.65]);
    trees.snapshot.category = "trees";
    expect(canCompare(trees, current)).toBe(false);
  });

  it("offers Compare on other results only and toggles it off again", () => {
    const onCompare = vi.fn();
    const entries = [historyEntry("1"), historyEntry("2")];
    const panel = (comparedId: string | null) => (
      <PredictionHistoryPanel
        open
        entries={entries}
        activeId="2"
        disabled={false}
        comparedId={comparedId}
        onSelect={vi.fn()}
        onCompare={onCompare}
        onClose={vi.fn()}
      />
    );
    const view = render(panel(null));
    const compare = () =>
      screen.getByRole("button", { name: "Compare with Model 1" });
    expect(
      screen.getAllByRole("button", { name: /^Compare with/ }),
    ).toHaveLength(1);
    expect(compare()).toHaveTextContent("Compare");
    fireEvent.click(compare());
    expect(onCompare).toHaveBeenLastCalledWith(entries[0]);

    view.rerender(panel("1"));
    expect(compare()).toHaveAttribute("aria-pressed", "true");
    expect(compare()).toHaveTextContent("Comparing");
    fireEvent.click(compare());
    expect(onCompare).toHaveBeenLastCalledWith(null);
  });

  it("disables Compare for a result from another area", () => {
    const entries = [
      inArea("1", [-13.3, 8.49, -13.29, 8.5]),
      historyEntry("2"),
    ];
    render(
      <PredictionHistoryPanel
        open
        entries={entries}
        activeId="2"
        disabled={false}
        comparedId={null}
        onSelect={vi.fn()}
        onCompare={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    expect(
      screen.getByRole("button", { name: "Compare with Model 1" }),
    ).toBeDisabled();
  });

  it("hides Compare while no result is on the map", () => {
    render(
      <PredictionHistoryPanel
        open
        entries={[historyEntry("1"), historyEntry("2")]}
        activeId={null}
        disabled={false}
        comparedId={null}
        onSelect={vi.fn()}
        onCompare={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    expect(screen.queryByRole("button", { name: /^Compare with/ })).toBeNull();
  });
});

describe("history kept in the tab across sign-in", () => {
  const PAGE = "/try-fair?model=a";

  afterEach(() => {
    vi.restoreAllMocks();
    sessionStorage.clear();
  });

  it("keeps every entry and the active one for the next page", () => {
    const history = [historyEntry("1"), historyEntry("2")];
    keepHistoryInTab(history, "1", PAGE);
    expect(readHistoryKeptInTab(PAGE)).toEqual({
      history,
      activeId: "1",
      url: PAGE,
      dropped: 0,
    });
  });

  it("drops the oldest entries until the rest fit the storage quota", () => {
    const setItem = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (
      this: Storage,
      key: string,
      value: string,
    ) {
      if (JSON.parse(value).history.length > 1) {
        throw new DOMException("full", "QuotaExceededError");
      }
      setItem.call(this, key, value);
    });
    const history = [historyEntry("1"), historyEntry("2"), historyEntry("3")];
    keepHistoryInTab(history, "1", PAGE);
    expect(readHistoryKeptInTab(PAGE)).toEqual({
      history: [history[2]],
      activeId: "3",
      url: PAGE,
      dropped: 2,
    });
  });

  it("keeps no active result when none was shown", () => {
    keepHistoryInTab([historyEntry("1")], null, PAGE);
    expect(readHistoryKeptInTab(PAGE)?.activeId).toBeNull();
  });

  it("leaves no older copy behind when even the newest result is too large", () => {
    keepHistoryInTab([historyEntry("1")], "1", PAGE);
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError");
    });
    keepHistoryInTab([historyEntry("2")], "2", PAGE);
    expect(readHistoryKeptInTab(PAGE)).toBeNull();
  });

  it("restores nothing on a different page, such as another model's link", () => {
    keepHistoryInTab([historyEntry("1")], "1", PAGE);
    expect(readHistoryKeptInTab("/try-fair?model=b")).toBeNull();
  });

  it("reads nothing once cleared, so a later visit starts fresh", () => {
    keepHistoryInTab([historyEntry("1")], "1", PAGE);
    clearHistoryKeptInTab();
    expect(readHistoryKeptInTab(PAGE)).toBeNull();
  });
});

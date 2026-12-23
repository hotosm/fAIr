import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { PropsWithChildren } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  bulkFeatureFeedback,
  createFeatureFeedback,
  deleteFeatureFeedback,
  getFeedbackRecords,
  updateFeatureFeedback,
  type FeedbackRecord,
} from "@/features/feedback/api/feedback";
import {
  useFeatureFeedback,
  type FeatureFeedbackContext,
} from "@/features/feedback/hooks/use-feature-feedback";
import { FeatureVerdict, FeedbackAction } from "@/features/feedback/types";
import { showErrorToast } from "@/utils";

vi.mock("@/features/feedback/api/feedback", () => ({
  bulkFeatureFeedback: vi.fn(),
  createFeatureFeedback: vi.fn(),
  updateFeatureFeedback: vi.fn(),
  deleteFeatureFeedback: vi.fn(),
  getFeedbackRecords: vi.fn(),
}));
vi.mock("@/utils", () => ({ showErrorToast: vi.fn() }));

const createMock = vi.mocked(createFeatureFeedback);
const updateMock = vi.mocked(updateFeatureFeedback);
const deleteMock = vi.mocked(deleteFeatureFeedback);
const recordsMock = vi.mocked(getFeedbackRecords);
const bulkMock = vi.mocked(bulkFeatureFeedback);

const makePredictions = (n: number): GeoJSON.FeatureCollection => ({
  type: "FeatureCollection",
  features: Array.from({ length: n }, (_, i) => ({
    type: "Feature",
    properties: { i },
    geometry: { type: "Point", coordinates: [i, i] },
  })),
});

const context: FeatureFeedbackContext = {
  stacId: "buildings",
  bbox: [0, 0, 3, 3],
  userId: 99,
  config: { zoom: 19 },
};

/** A saved record on the point feature at index `i`. */
const savedRecord = (
  id: number,
  i: number,
  action: FeedbackAction,
): FeedbackRecord => ({
  type: "Feature",
  geometry: { type: "Point", coordinates: [i, i] },
  properties: {
    id,
    stac_id: "buildings",
    action,
    comments: "",
    config: {},
    created_at: "2026-11-09T00:00:00Z",
  },
});

const render = (
  predictions: GeoJSON.FeatureCollection,
  feedbackContext: FeatureFeedbackContext = context,
) => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const wrapper = ({ children }: PropsWithChildren) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return renderHook(() => useFeatureFeedback(predictions, feedbackContext), {
    wrapper,
  });
};

beforeEach(() => {
  vi.clearAllMocks();
  recordsMock.mockResolvedValue([]);
});

const onMapRequest = (record: FeedbackRecord, predictionId: number) => ({
  ...record,
  properties: { ...record.properties, config: { prediction_id: predictionId } },
});

describe("useFeatureFeedback", () => {
  it("leaves out marks made on map requests in try-now", async () => {
    recordsMock.mockResolvedValue([
      savedRecord(11, 0, FeedbackAction.ACCEPT),
      onMapRequest(savedRecord(12, 1, FeedbackAction.REJECT), 94),
    ]);
    const { result } = render(makePredictions(2));

    await waitFor(() =>
      expect(result.current.verdicts).toEqual({ 0: FeatureVerdict.VALID }),
    );
  });

  it("reads and saves a map request's own marks", async () => {
    const predictions = makePredictions(2);
    recordsMock.mockResolvedValue([
      savedRecord(11, 0, FeedbackAction.ACCEPT),
      onMapRequest(savedRecord(12, 1, FeedbackAction.REJECT), 94),
    ]);
    const { result } = render(predictions, { ...context, predictionId: 94 });

    await waitFor(() =>
      expect(result.current.verdicts).toEqual({ 1: FeatureVerdict.INVALID }),
    );
    expect(recordsMock).toHaveBeenCalledWith({
      stacId: "buildings",
      bbox: [0, 0, 3, 3],
      userId: 99,
      predictionId: 94,
    });

    await act(() => result.current.toggleVerdict(0, FeatureVerdict.VALID));
    expect(createMock).toHaveBeenCalledWith({
      stacId: "buildings",
      geometry: predictions.features[0].geometry,
      action: FeedbackAction.ACCEPT,
      config: { zoom: 19, prediction_id: 94 },
    });
  });

  it("colours features from the user's saved feedback", async () => {
    recordsMock.mockResolvedValue([
      savedRecord(11, 0, FeedbackAction.ACCEPT),
      savedRecord(12, 2, FeedbackAction.REJECT),
    ]);
    const { result } = render(makePredictions(3));

    await waitFor(() =>
      expect(result.current.verdicts).toEqual({
        0: FeatureVerdict.VALID,
        2: FeatureVerdict.INVALID,
      }),
    );
    expect(result.current.validFeatures.features).toHaveLength(1);
    expect(result.current.invalidFeatures.features).toHaveLength(1);
    expect(recordsMock).toHaveBeenCalledWith({
      stacId: "buildings",
      bbox: [0, 0, 3, 3],
      userId: 99,
    });
  });

  it("creates a record for a new mark, then shows the saved state", async () => {
    const predictions = makePredictions(2);
    createMock.mockResolvedValue(savedRecord(42, 1, FeedbackAction.ACCEPT));
    const { result } = render(predictions);
    await waitFor(() => expect(recordsMock).toHaveBeenCalled());

    recordsMock.mockResolvedValue([savedRecord(42, 1, FeedbackAction.ACCEPT)]);
    await act(() => result.current.toggleVerdict(1, FeatureVerdict.VALID));

    expect(createMock).toHaveBeenCalledWith({
      stacId: "buildings",
      geometry: predictions.features[1].geometry,
      action: FeedbackAction.ACCEPT,
      config: { zoom: 19 },
    });
    expect(result.current.verdicts).toEqual({ 1: FeatureVerdict.VALID });
    expect(result.current.isSaving).toBe(false);
  });

  it("updates an existing record when switching thumbs", async () => {
    recordsMock.mockResolvedValue([savedRecord(42, 0, FeedbackAction.ACCEPT)]);
    const { result } = render(makePredictions(1));
    await waitFor(() =>
      expect(result.current.verdicts).toEqual({ 0: FeatureVerdict.VALID }),
    );

    recordsMock.mockResolvedValue([savedRecord(42, 0, FeedbackAction.REJECT)]);
    await act(() => result.current.toggleVerdict(0, FeatureVerdict.INVALID));

    expect(updateMock).toHaveBeenCalledWith({
      id: 42,
      action: FeedbackAction.REJECT,
    });
    expect(createMock).not.toHaveBeenCalled();
    expect(result.current.verdicts).toEqual({ 0: FeatureVerdict.INVALID });
  });

  it("deletes the record when the active thumb is clicked again", async () => {
    recordsMock.mockResolvedValue([savedRecord(42, 0, FeedbackAction.ACCEPT)]);
    const { result } = render(makePredictions(1));
    await waitFor(() =>
      expect(result.current.verdicts).toEqual({ 0: FeatureVerdict.VALID }),
    );

    recordsMock.mockResolvedValue([]);
    await act(() => result.current.toggleVerdict(0, FeatureVerdict.VALID));

    expect(deleteMock).toHaveBeenCalledWith({ id: 42 });
    expect(result.current.verdicts).toEqual({});
  });

  it("shows the new mark while it is saving", async () => {
    let finishSave: () => void = () => {};
    createMock.mockImplementation(
      () =>
        new Promise((resolve) => {
          finishSave = () => resolve(savedRecord(1, 0, FeedbackAction.ACCEPT));
        }),
    );
    const { result } = render(makePredictions(1));
    await waitFor(() => expect(recordsMock).toHaveBeenCalled());

    let saving: Promise<void> = Promise.resolve();
    act(() => {
      saving = result.current.toggleVerdict(0, FeatureVerdict.VALID);
    });
    expect(result.current.verdicts).toEqual({ 0: FeatureVerdict.VALID });
    expect(result.current.isSaving).toBe(true);

    // Clicks are ignored until the save finishes.
    await act(() => result.current.toggleVerdict(0, FeatureVerdict.INVALID));
    await waitFor(() => expect(createMock).toHaveBeenCalledOnce());

    recordsMock.mockResolvedValue([savedRecord(1, 0, FeedbackAction.ACCEPT)]);
    await act(async () => {
      finishSave();
      await saving;
    });
    expect(updateMock).not.toHaveBeenCalled();
    expect(result.current.isSaving).toBe(false);
  });

  it("keeps the selection unchanged while its marks save", async () => {
    let finishSave: () => void = () => {};
    bulkMock.mockImplementation(
      () => new Promise<void>((resolve) => (finishSave = resolve)),
    );
    const { result } = render(makePredictions(4));
    await waitFor(() => expect(recordsMock).toHaveBeenCalled());
    act(() => result.current.addToSelection([0, 1]));

    let saving: Promise<void> = Promise.resolve();
    act(() => {
      saving = result.current.markSelected(FeatureVerdict.VALID);
    });
    act(() => result.current.addToSelection([2]));
    act(() => result.current.addToSelection([0], true));
    act(() => result.current.select(3));
    act(() => result.current.select(null));
    expect(result.current.selectedIds).toEqual([0, 1]);

    await waitFor(() => expect(bulkMock).toHaveBeenCalledOnce());
    await act(async () => {
      finishSave();
      await saving;
    });
    act(() => result.current.select(3));
    expect(result.current.selectedIds).toEqual([3]);
  });

  it("goes back to the saved state and shows a toast when saving fails", async () => {
    const error = new Error("boom");
    createMock.mockRejectedValue(error);
    const { result } = render(makePredictions(1));
    await waitFor(() => expect(recordsMock).toHaveBeenCalled());

    await act(() => result.current.toggleVerdict(0, FeatureVerdict.VALID));

    expect(result.current.verdicts).toEqual({});
    expect(showErrorToast).toHaveBeenCalledWith(error);
  });

  it("clears the selection when a new prediction arrives", async () => {
    const client = new QueryClient();
    const wrapper = ({ children }: PropsWithChildren) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    const { result, rerender } = renderHook(
      ({ predictions }) => useFeatureFeedback(predictions, context),
      { initialProps: { predictions: makePredictions(2) }, wrapper },
    );
    act(() => result.current.select(1));
    expect(result.current.selectedIds).toEqual([1]);

    rerender({ predictions: makePredictions(2) });
    expect(result.current.selectedIds).toEqual([]);
  });

  it("toggles one feature and adds many to the selection", async () => {
    const { result } = render(makePredictions(4));
    act(() => result.current.select(0));
    // A box over a tile edge returns a feature once per tile.
    act(() => result.current.addToSelection([2, 0, 3, 2]));
    expect(result.current.selectedIds).toEqual([0, 2, 3]);

    act(() => result.current.addToSelection([2], true));
    expect(result.current.selectedIds).toEqual([0, 3]);
    act(() => result.current.addToSelection([1], true));
    expect(result.current.selectedIds).toEqual([0, 3, 1]);
  });

  it("marks every selected feature in one request, then clears the selection", async () => {
    recordsMock.mockResolvedValue([
      onMapRequest(savedRecord(7, 1, FeedbackAction.REJECT), 94),
      onMapRequest(savedRecord(8, 2, FeedbackAction.ACCEPT), 94),
    ]);
    bulkMock.mockResolvedValue(undefined);
    const { result } = render(makePredictions(3), {
      ...context,
      predictionId: 94,
    });
    await waitFor(() =>
      expect(result.current.verdicts).toEqual({
        1: FeatureVerdict.INVALID,
        2: FeatureVerdict.VALID,
      }),
    );
    act(() => result.current.addToSelection([0, 1, 2]));

    await act(() => result.current.markSelected(FeatureVerdict.VALID));

    // Feature 2 is already valid, so only 0 (new) and 1 (record 7) are sent.
    expect(bulkMock).toHaveBeenCalledExactlyOnceWith({
      stacId: "buildings",
      action: FeedbackAction.ACCEPT,
      config: { zoom: 19, prediction_id: 94 },
      geometries: [{ type: "Point", coordinates: [0, 0] }],
      ids: [7],
    });
    expect(createMock).not.toHaveBeenCalled();
    expect(updateMock).not.toHaveBeenCalled();
    expect(result.current.selectedIds).toEqual([]);
  });

  it("shows the marks while a selection saves and keeps it when saving fails", async () => {
    let failSave: (error: Error) => void = () => {};
    bulkMock.mockImplementation(
      () =>
        new Promise((_, reject) => {
          failSave = reject;
        }),
    );
    const { result } = render(makePredictions(2));
    await waitFor(() => expect(recordsMock).toHaveBeenCalled());
    act(() => result.current.addToSelection([0, 1]));

    let saving: Promise<void> = Promise.resolve();
    act(() => {
      saving = result.current.markSelected(FeatureVerdict.INVALID);
    });
    expect(result.current.verdicts).toEqual({
      0: FeatureVerdict.INVALID,
      1: FeatureVerdict.INVALID,
    });
    expect(result.current.isSaving).toBe(true);

    await waitFor(() => expect(bulkMock).toHaveBeenCalledOnce());
    const error = new Error("boom");
    await act(async () => {
      failSave(error);
      await saving;
    });
    expect(result.current.verdicts).toEqual({});
    expect(result.current.selectedIds).toEqual([0, 1]);
    expect(showErrorToast).toHaveBeenCalledWith(error);
  });

  const classed = (classes: number[]): GeoJSON.FeatureCollection => ({
    type: "FeatureCollection",
    features: classes.map((damage_class, i) => ({
      type: "Feature",
      properties: { damage_class },
      geometry: { type: "Point", coordinates: [i, i] },
    })),
  });

  it("keeps the shown class on a single mark", async () => {
    createMock.mockResolvedValue(savedRecord(42, 1, FeedbackAction.ACCEPT));
    const { result } = render(classed([0, 3]), {
      ...context,
      classProperty: "damage_class",
    });
    await waitFor(() => expect(recordsMock).toHaveBeenCalled());

    await act(() => result.current.toggleVerdict(1, FeatureVerdict.VALID));

    expect(createMock).toHaveBeenCalledWith(
      expect.objectContaining({ config: { zoom: 19, damage_class: 3 } }),
    );
  });

  it("sends a selection of mixed classes as one request per class", async () => {
    bulkMock.mockResolvedValue(undefined);
    const { result } = render(classed([3, 1, 3]), {
      ...context,
      classProperty: "damage_class",
    });
    await waitFor(() => expect(recordsMock).toHaveBeenCalled());
    act(() => result.current.addToSelection([0, 1, 2]));

    await act(() => result.current.markSelected(FeatureVerdict.VALID));

    expect(
      bulkMock.mock.calls.map(([{ config, geometries }]) => [
        config,
        geometries.map((g) => (g as GeoJSON.Point).coordinates[0]),
      ]),
    ).toEqual([
      [{ zoom: 19, damage_class: 3 }, [0, 2]],
      [{ zoom: 19, damage_class: 1 }, [1]],
    ]);
  });

  it("splits a selection above 500 marks into requests of at most 500", async () => {
    bulkMock.mockResolvedValue(undefined);
    const { result } = render(makePredictions(1001));
    await waitFor(() => expect(recordsMock).toHaveBeenCalled());
    act(() =>
      result.current.addToSelection(Array.from({ length: 1001 }, (_, i) => i)),
    );

    await act(() => result.current.markSelected(FeatureVerdict.VALID));

    expect(
      bulkMock.mock.calls.map(([payload]) => payload.geometries.length),
    ).toEqual([500, 500, 1]);
    const sent = bulkMock.mock.calls.flatMap(([payload]) => payload.geometries);
    expect(new Set(sent.map((g) => JSON.stringify(g))).size).toBe(1001);
  });

  it("refreshes the saved marks after a failed chunk, so a retry skips them", async () => {
    const { result } = render(makePredictions(501));
    await waitFor(() => expect(recordsMock).toHaveBeenCalled());
    act(() =>
      result.current.addToSelection(Array.from({ length: 501 }, (_, i) => i)),
    );
    const firstChunk = (index: number) =>
      savedRecord(1000 + index, index, FeedbackAction.ACCEPT);
    bulkMock
      .mockImplementationOnce(async () => {
        recordsMock.mockResolvedValue(
          Array.from({ length: 500 }, (_, i) => firstChunk(i)),
        );
      })
      .mockRejectedValueOnce(new Error("boom"));

    await act(() => result.current.markSelected(FeatureVerdict.VALID));
    expect(result.current.selectedIds).toHaveLength(501);

    bulkMock.mockClear();
    bulkMock.mockResolvedValue(undefined);
    await act(() => result.current.markSelected(FeatureVerdict.VALID));

    expect(bulkMock).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        ids: [],
        geometries: [{ type: "Point", coordinates: [500, 500] }],
      }),
    );
  });
});

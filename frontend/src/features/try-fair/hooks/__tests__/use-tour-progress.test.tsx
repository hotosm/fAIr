import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { useTourProgress } from "@/features/try-fair/hooks/use-tour-progress";
import {
  type TourPath,
  useTourStore,
} from "@/features/try-fair/utils/tour-store";

type Progress = Parameters<typeof useTourProgress>[0];
const results: GeoJSON.FeatureCollection = {
  type: "FeatureCollection",
  features: [],
};
const nothing: Progress = {
  modelId: null,
  isPickerOpen: false,
  results: null,
  marks: 0,
  isSavingMarks: false,
};
const step = () => useTourStore.getState().step;
const at = (
  start: number,
  initialProps: Progress,
  path: TourPath = "samples",
) => {
  act(() => useTourStore.setState({ welcomed: true, step: start, path }));
  return renderHook((props) => useTourProgress(props), { initialProps });
};

beforeEach(() => {
  localStorage.clear();
  useTourStore.setState({ welcomed: true, step: null, path: "samples" });
});

afterEach(cleanup);

describe("useTourProgress", () => {
  it("moves on as the user picks a model, finishes a run and saves a mark", () => {
    const { rerender } = at(0, nothing);
    rerender({ ...nothing, modelId: "buildings" });
    expect(step()).toBe(1);
    const picked = { ...nothing, modelId: "buildings" };
    rerender({ ...picked, results });
    expect(step()).toBe(2);
    rerender({ ...picked, results, marks: 1, isSavingMarks: true });
    expect(step()).toBe(2);
    rerender({ ...picked, results, marks: 1 });
    expect(step()).toBe(3);
  });

  it("waits for a new pick when a model was already chosen as the step opened", () => {
    const { rerender } = at(0, { ...nothing, modelId: "buildings" });
    rerender({ ...nothing, modelId: "buildings" });
    expect(step()).toBe(0);
    rerender({ ...nothing, modelId: "trees" });
    expect(step()).toBe(1);
  });

  it("on the Setup path, ends the tour when the picker is closed without Apply", () => {
    const { rerender } = at(2, { ...nothing, isPickerOpen: true }, "setup");
    rerender({ ...nothing, isPickerOpen: true, modelId: "buildings" });
    expect(step()).toBe(2);
    rerender({ ...nothing, modelId: "buildings" });
    expect(step()).toBeNull();
  });

  it("keeps the Advanced tour on its imagery step, which is outside the picker", () => {
    const { rerender } = at(1, { ...nothing, isPickerOpen: true }, "advanced");
    rerender(nothing);
    expect(step()).toBe(1);
  });

  it("keeps the Samples tour going when the picker closes", () => {
    const { rerender } = at(1, { ...nothing, isPickerOpen: true });
    rerender(nothing);
    expect(step()).toBe(1);
  });

  it("doesn't count marks saved before, loaded once the results are back", () => {
    const { rerender } = at(2, { ...nothing, results });
    rerender({ ...nothing, results, marks: 3 });
    expect(step()).toBe(2);
  });

  it("stays when a save fails", () => {
    const { rerender } = at(2, { ...nothing, results, marks: 3 });
    rerender({ ...nothing, results, marks: 4, isSavingMarks: true });
    rerender({ ...nothing, results, marks: 3 });
    expect(step()).toBe(2);
  });

  it("doesn't move on again after Back", () => {
    const { rerender } = at(1, { ...nothing, results });
    act(() => useTourStore.getState().back());
    rerender({ ...nothing, results });
    expect(step()).toBe(0);
  });

  it("moves on when the picker closes on the model it opened with", () => {
    const preselected = { ...nothing, modelId: "buildings" };
    const { rerender } = at(0, { ...preselected, isPickerOpen: true });
    rerender({ ...preselected, isPickerOpen: true });
    expect(step()).toBe(0);
    rerender(preselected);
    expect(step()).toBe(1);
  });

  it("waits for the picker to close after a pick", () => {
    const { rerender } = at(0, { ...nothing, isPickerOpen: true });
    rerender({ ...nothing, modelId: "buildings", isPickerOpen: true });
    expect(step()).toBe(0);
    rerender({ ...nothing, modelId: "buildings" });
    expect(step()).toBe(1);
  });

  it("does nothing while the tour is closed", () => {
    const { rerender } = renderHook((props) => useTourProgress(props), {
      initialProps: nothing,
    });
    rerender({ ...nothing, modelId: "buildings", results, marks: 1 });
    expect(step()).toBeNull();
  });
});

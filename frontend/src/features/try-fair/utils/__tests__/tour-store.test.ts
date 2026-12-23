import { act } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { TRY_FAIR_TOUR_LOCAL_STORAGE_KEY } from "@/config";
import { useTourStore } from "@/features/try-fair/utils/tour-store";

beforeEach(() => {
  localStorage.clear();
  useTourStore.setState({ welcomed: false, step: null });
});

describe("useTourStore", () => {
  it("walks the steps and closes after the last", () => {
    const tour = () => useTourStore.getState();
    act(() => tour().start("samples"));
    expect(tour().step).toBe(0);
    act(() => tour().back());
    expect(tour().step).toBe(0);
    for (let index = 1; index < 4; index += 1) {
      act(() => tour().next());
      expect(tour().step).toBe(index);
    }
    act(() => tour().next());
    expect(tour().step).toBeNull();
  });

  it("walks the six Setup steps, then closes", () => {
    const tour = () => useTourStore.getState();
    act(() => tour().start("setup"));
    for (let index = 1; index < 6; index += 1) act(() => tour().next());
    expect(tour().step).toBe(5);
    act(() => tour().next());
    expect(tour().step).toBeNull();
  });

  it("keeps only the answer to the welcome offer between visits", () => {
    act(() => useTourStore.getState().start("samples"));
    const stored = JSON.parse(
      localStorage.getItem(TRY_FAIR_TOUR_LOCAL_STORAGE_KEY) ?? "{}",
    );
    expect(stored.state).toEqual({ welcomed: true });
  });
});

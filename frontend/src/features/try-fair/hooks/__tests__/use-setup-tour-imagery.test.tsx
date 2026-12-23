import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ImagerySource, TileServiceType } from "@/enums";
import {
  isSetupApplied,
  useSetupTourImagery,
} from "@/features/try-fair/hooks/use-setup-tour-imagery";
import type { ImagerySelection } from "@/features/try-fair/types/imagery-types";
import { useTourStore } from "@/features/try-fair/utils/tour-store";

const imagery = (tileUrl: string): ImagerySelection => ({
  source: ImagerySource.CUSTOM,
  tileUrl,
  tileServiceType: TileServiceType.XYZ,
  bounds: null,
});
const sample = imagery("https://example.com/sample/{z}/{x}/{y}");
const own = imagery("https://example.com/own/{z}/{x}/{y}");

type Props = {
  onScreen: ImagerySelection | null;
  applied: ImagerySelection | null;
  staged?: ImagerySelection | null;
};
const run = (initialProps: Props) => {
  const stage = vi.fn();
  const hook = renderHook(
    ({ onScreen, applied, staged = null }: Props) =>
      useSetupTourImagery(onScreen, staged, applied, stage),
    { initialProps },
  );
  return { stage, ...hook };
};

describe("useSetupTourImagery", () => {
  beforeEach(() =>
    useTourStore.setState({ welcomed: true, step: null, path: "samples" }),
  );
  afterEach(cleanup);

  it("stages the imagery on screen when the Setup tour starts", () => {
    const { stage } = run({ onScreen: sample, applied: null });
    act(() => useTourStore.getState().start("setup"));
    expect(stage).toHaveBeenCalledWith(sample);
  });

  it("keeps the user's own applied imagery", () => {
    const { stage } = run({ onScreen: own, applied: own });
    act(() => useTourStore.getState().start("setup"));
    expect(stage).not.toHaveBeenCalled();
  });

  it("keeps imagery the user already staged", () => {
    const { stage } = run({ onScreen: sample, applied: null, staged: own });
    act(() => useTourStore.getState().start("setup"));
    expect(stage).not.toHaveBeenCalled();
  });

  it("stages nothing on the samples tour", () => {
    const { stage } = run({ onScreen: sample, applied: null });
    act(() => useTourStore.getState().start("samples"));
    expect(stage).not.toHaveBeenCalled();
  });

  it("stages the imagery once it finishes loading", () => {
    const { stage, rerender } = run({ onScreen: null, applied: null });
    act(() => useTourStore.getState().start("setup"));
    rerender({ onScreen: sample, applied: null });
    expect(stage).toHaveBeenCalledWith(sample);
  });
});

describe("isSetupApplied", () => {
  it("is applied when the same imagery is picked again", () => {
    expect(isSetupApplied(own, imagery(own.tileUrl))).toBe(true);
  });

  it("is applied when nothing is staged", () => {
    expect(isSetupApplied(own, null)).toBe(true);
  });

  it("waits for Apply when other imagery is staged", () => {
    expect(isSetupApplied(own, sample)).toBe(false);
  });

  it("waits for Apply when nothing is applied yet", () => {
    expect(isSetupApplied(null, sample)).toBe(false);
  });
});

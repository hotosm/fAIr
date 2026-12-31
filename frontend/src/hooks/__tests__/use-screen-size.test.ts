import { renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import useScreenSize from "@/hooks/use-screen-size";

describe("useScreenSize", () => {
  it.each([
    [639, true],
    [640, true],
    [767, true],
    [768, false],
  ])("at %i px wide, isSmallViewport is %s", (width, isSmall) => {
    window.innerWidth = width;
    const { result } = renderHook(() => useScreenSize());
    expect(result.current.isSmallViewport).toBe(isSmall);
  });

  it("knows a phone is small on the very first render", () => {
    window.innerWidth = 390;
    const renders: boolean[] = [];
    renderHook(() => {
      const { isSmallViewport } = useScreenSize();
      renders.push(isSmallViewport);
    });
    expect(renders[0]).toBe(true);
  });
});

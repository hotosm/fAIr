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
});

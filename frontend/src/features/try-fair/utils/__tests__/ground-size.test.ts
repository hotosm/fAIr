import { describe, expect, it } from "vitest";
import { groundSizePerPixel } from "@/features/try-fair/utils/common";

describe("groundSizePerPixel", () => {
  it.each([
    [19, 27.93, "26 cm"],
    [17, 27.93, "1.1 m"],
    [19, 0, "30 cm"],
  ])("gives zoom %s at latitude %s as %s", (zoom, latitude, expected) => {
    expect(groundSizePerPixel(zoom, latitude)).toBe(expected);
  });
});

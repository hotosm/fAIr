import { describe, expect, it } from "vitest";
import { mapFitPadding } from "@/features/try-fair/utils/map-fit-padding";

describe("mapFitPadding", () => {
  it("keeps the desktop grid clear of the settings panel and map controls", () => {
    expect(mapFitPadding(false)).toEqual({
      top: 40,
      right: 64,
      bottom: 40,
      left: 356,
    });
  });
});

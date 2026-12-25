import { describe, expect, it } from "vitest";
import { overridesMatchDefaults } from "@/features/try-fair/utils/common";

const defaults = { confidence_threshold: 0.08, min_road_length_m: 10 };

describe("overridesMatchDefaults", () => {
  it("treats a restored run's default settings as unchanged", () => {
    expect(overridesMatchDefaults({ min_road_length_m: 10 }, defaults)).toBe(
      true,
    );
  });

  it("treats a setting that differs from the default as changed", () => {
    expect(overridesMatchDefaults({ min_road_length_m: 25 }, defaults)).toBe(
      false,
    );
  });

  it("treats a setting the model doesn't have as changed", () => {
    expect(overridesMatchDefaults({ tile_overlap: 0.2 }, defaults)).toBe(false);
  });
});

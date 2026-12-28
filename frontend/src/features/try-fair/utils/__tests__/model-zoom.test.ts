import { expect, it } from "vitest";
import { getModelZoom } from "@/features/try-fair/utils/common";

it("offers zoom 16 to 24 when the model gives no range", () => {
  expect(getModelZoom(null)).toEqual({ recommended: 19, min: 16, max: 24 });
});

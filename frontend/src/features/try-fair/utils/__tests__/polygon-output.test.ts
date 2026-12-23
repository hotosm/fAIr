import { describe, expect, it } from "vitest";
import type { BaseModelStacItem } from "@/features/try-fair/api/stac";
import {
  hasPolygonOutput,
  OUTPUT_TYPES,
  outputTypesFor,
} from "@/features/try-fair/utils/common";

const model = (keywords: string[]): BaseModelStacItem =>
  ({ properties: { keywords } }) as unknown as BaseModelStacItem;

describe("hasPolygonOutput()", () => {
  it("is true for a polygon model", () => {
    expect(hasPolygonOutput(model(["building", "polygon"]))).toBe(true);
  });

  it("is false for a point-only model", () => {
    expect(hasPolygonOutput(model(["tree", "point"]))).toBe(false);
  });

  it("is true for a model that outputs points and polygons", () => {
    expect(hasPolygonOutput(model(["tree", "point", "polygon"]))).toBe(true);
  });
});

describe("outputTypesFor()", () => {
  it("offers lines in place of polygon for a line model", () => {
    const labels = outputTypesFor(model(["road", "line"])).map(
      ({ label }) => label,
    );
    expect(labels).toEqual(["Points", "Lines", "Clusters"]);
  });

  it("keeps polygon for polygon models and when no model is selected", () => {
    const labels = (options: typeof OUTPUT_TYPES) =>
      options.map(({ label }) => label);
    expect(labels(outputTypesFor(model(["building", "polygon"])))).toEqual([
      "Points",
      "Polygons",
      "Clusters",
    ]);
    expect(labels(outputTypesFor(null))).toEqual([
      "Points",
      "Polygons",
      "Clusters",
    ]);
  });
});

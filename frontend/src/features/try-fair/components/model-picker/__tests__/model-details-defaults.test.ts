import { describe, expect, it } from "vitest";
import {
  listedDefaults,
  modelOutputLabel,
} from "@/features/try-fair/components/model-picker/model-details-dialog";
import type {
  BaseModelStacItem,
  InferenceParam,
} from "@/features/try-fair/api/stac";

const param = (key: string, defaultValue: unknown) =>
  ({
    key,
    value: defaultValue,
    spec: { key, default: defaultValue },
  }) as InferenceParam;

describe("model details default settings", () => {
  it("lists settings with a default and leaves out those with an empty one", () => {
    const threshold = param("confidence_threshold", 0.5);
    const tiled = param("tile_overlap", 0);
    const listed = listedDefaults([
      threshold,
      param("buildings_geojson_uri", ""),
      tiled,
    ]);
    expect(listed).toEqual([threshold, tiled]);
  });
});

const withKeywords = (keywords: string[]) =>
  ({ properties: { keywords } }) as unknown as BaseModelStacItem;

describe("model details output", () => {
  it("names both outputs for a model tagged with points and polygons", () => {
    expect(modelOutputLabel(withKeywords(["trees", "point", "polygon"]))).toBe(
      "Points and polygons",
    );
  });

  it("names a single output for points-only and polygon-only models", () => {
    expect(modelOutputLabel(withKeywords(["trees", "point"]))).toBe("Points");
    expect(modelOutputLabel(withKeywords(["buildings", "polygon"]))).toBe(
      "Polygon",
    );
  });

  it("names lines for a model tagged with line", () => {
    expect(modelOutputLabel(withKeywords(["road", "line"]))).toBe("Lines");
  });
});

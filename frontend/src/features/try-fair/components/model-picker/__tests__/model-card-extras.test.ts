import { describe, expect, it } from "vitest";
import type { BaseModelStacItem } from "@/features/try-fair/api/stac";
import {
  formatScaled,
  getModelMetrics,
  presentSplits,
  hasTrainingArea,
} from "@/features/try-fair/components/model-picker/model-card-extras";

const item = (
  properties: Partial<BaseModelStacItem["properties"]>,
  extent?: [number, number, number, number],
): BaseModelStacItem => {
  if (!extent) return { properties } as unknown as BaseModelStacItem;
  const [west, south, east, north] = extent;
  return {
    properties,
    geometry: {
      type: "Polygon",
      coordinates: [
        [
          [west, south],
          [east, south],
          [east, north],
          [west, north],
          [west, south],
        ],
      ],
    },
  } as unknown as BaseModelStacItem;
};

describe("getModelMetrics()", () => {
  it("names each recorded score from the spec and skips unrecorded ones", () => {
    const metrics = getModelMetrics(
      item({
        "fair:metrics_spec": [
          { key: "f1", name: "Object F1", description: "Match at IoU 0.3" },
          { key: "recall", name: "Recall" },
        ],
        "fair:metrics": { f1: 0.78612 },
      }),
    );
    expect(metrics).toEqual([
      {
        key: "f1",
        name: "Object F1",
        description: "Match at IoU 0.3",
        value: "0.786",
      },
    ]);
  });

  it("is empty without recorded scores", () => {
    expect(getModelMetrics(item({}))).toEqual([]);
  });
});

describe("hasTrainingArea()", () => {
  it("is true for a local footprint", () => {
    expect(hasTrainingArea(item({}, [-74.17, 4.52, -74.06, 4.59]))).toBe(true);
  });

  it("is false without a footprint", () => {
    expect(hasTrainingArea(item({}))).toBe(false);
  });

  it("is false for a global footprint", () => {
    expect(hasTrainingArea(item({}, [-180, -90, 180, 90]))).toBe(false);
  });
});

describe("formatScaled()", () => {
  it.each([
    [32174509, "", "32.2 M"],
    [233656732964, "FLOPs", "233.7 GFLOPs"],
    [1649267956224, "FLOPs", "1.6 TFLOPs"],
    [512, "", "512"],
    [999950, "", "1.0 M"],
  ])("writes %d %s as %s", (value, unit, expected) => {
    expect(formatScaled(value, unit)).toBe(expected);
  });

  it("is null without a value", () => {
    expect(formatScaled(undefined)).toBeNull();
  });
});

describe("presentSplits()", () => {
  const area = (split: string): GeoJSON.Feature => ({
    type: "Feature",
    properties: { "ml-aoi:split": split },
    geometry: { type: "Point", coordinates: [0, 0] },
  });

  it("lists the splits in the file in train, validate, test order", () => {
    expect(
      presentSplits({
        type: "FeatureCollection",
        features: [area("validate"), area("train")],
      }),
    ).toEqual(["train", "validate"]);
  });

  it("is empty before the file loads", () => {
    expect(presentSplits(undefined)).toEqual([]);
  });
});

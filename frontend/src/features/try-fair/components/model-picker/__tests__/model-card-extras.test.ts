import { describe, expect, it } from "vitest";
import type { BaseModelStacItem } from "@/features/try-fair/api/stac";
import {
  getModelMetrics,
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

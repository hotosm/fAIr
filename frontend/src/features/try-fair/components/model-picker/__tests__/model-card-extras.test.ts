import { describe, expect, it } from "vitest";
import type { BaseModelStacItem } from "@/features/try-fair/api/stac";
import {
  accuracyScope,
  datasetLink,
  describeInputs,
  formatDuration,
  formatScaled,
  formatSetting,
  getTrainingSettings,
  lossChartPoints,
  getModelMetrics,
  presentSplits,
  hasTrainingArea,
  heldOutArea,
  splitMarkers,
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
        change: null,
      },
    ]);
  });

  it("states each score's change from the base model as shown on screen, with a minus sign for drops, 0.000 when it rounds to zero, and null without a base score", () => {
    const metrics = getModelMetrics(
      item({
        "fair:metrics_spec": [
          { key: "f1", name: "F1" },
          { key: "iou", name: "IoU" },
          { key: "recall", name: "Recall" },
          { key: "precision", name: "Precision" },
          { key: "accuracy", name: "Accuracy" },
        ],
        "fair:metrics": {
          f1: 0.6672,
          iou: 0.6922,
          recall: 0.65,
          precision: 0.6676,
          accuracy: 0.65,
        },
        "fair:baseline_metrics": {
          f1: 0.6622,
          iou: 0.6923,
          recall: 0.6703,
          precision: 0.6624,
        },
      }),
    );
    expect(metrics.map(({ change }) => change)).toEqual([
      "+0.005",
      "0.000",
      "\u22120.020",
      "+0.006",
      null,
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

  it("is true for a global footprint with published split areas", () => {
    const global = item({}, [-155, -35, 139, 40]);
    expect(
      hasTrainingArea({
        ...global,
        assets: { splits: { href: "https://data.example/splits.geojson" } },
      } as unknown as BaseModelStacItem),
    ).toBe(true);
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

describe("heldOutArea()", () => {
  const area = (split: string): GeoJSON.Feature => ({
    type: "Feature",
    properties: { "ml-aoi:split": split },
    geometry: { type: "Point", coordinates: [0, 0] },
  });
  const areas = (...splits: string[]): GeoJSON.FeatureCollection => ({
    type: "FeatureCollection",
    features: splits.map(area),
  });

  it("picks the test area when the run held one out", () => {
    expect(heldOutArea(areas("train", "validate", "test"))?.split).toBe("test");
  });

  it("falls back to the validation area without a test area", () => {
    expect(heldOutArea(areas("train", "validate"))?.split).toBe("validate");
  });

  it("skips an area without geometry", () => {
    expect(
      heldOutArea({
        type: "FeatureCollection",
        features: [
          { ...area("validate"), geometry: null } as unknown as GeoJSON.Feature,
        ],
      }),
    ).toBeUndefined();
  });

  it("is undefined with only a training area or before the file loads", () => {
    expect(heldOutArea(areas("train"))).toBeUndefined();
    expect(heldOutArea(undefined)).toBeUndefined();
  });
});

describe("formatSetting()", () => {
  it.each([
    [0.9626, "0.96"],
    [2.6465, "2.6"],
    [0.00005, "0.00005"],
    [1500, "1500"],
    ["hot_global", "hot_global"],
    [true, "true"],
  ])("prints %s as %s", (value, expected) => {
    expect(formatSetting(value)).toBe(expected);
  });
});

describe("formatDuration()", () => {
  it.each([
    [37.4, "37 s"],
    [600, "10 min"],
    [5400, "1 h 30 min"],
  ])("prints %s seconds as %s", (seconds, expected) => {
    expect(formatDuration(seconds)).toBe(expected);
  });
});

describe("accuracyScope()", () => {
  it("names the test split when the run held one out", () => {
    expect(
      accuracyScope(item({ "fair:split": { val_count: 8, test_count: 1234 } })),
    ).toBe("Test split (1,234)");
  });

  it("names the validation split without a test split", () => {
    expect(accuracyScope(item({ "fair:split": { val_count: 8 } }))).toBe(
      "Validation split (8)",
    );
  });

  it("is null without split counts", () => {
    expect(accuracyScope(item({}))).toBeNull();
  });
});

describe("describeInputs()", () => {
  it("lists the input names with the band count", () => {
    expect(
      describeInputs(
        item({
          "mlm:input": [
            { name: "pre", bands: ["r", "g", "b"] },
            { name: "post", bands: ["r", "g", "b"] },
          ],
        }),
      ),
    ).toBe("pre, post, 3 bands");
  });

  it("is null without inputs", () => {
    expect(describeInputs(item({ "mlm:input": [] }))).toBeNull();
  });
});

describe("getTrainingSettings()", () => {
  it("keeps only training settings, without their prefix", () => {
    expect(
      getTrainingSettings(
        item({
          "mlm:hyperparameters": {
            "training.epochs": 15,
            "training.learning_rate": 0.000123456,
            "inference.confidence_threshold": 0.4371,
          },
        }),
      ),
    ).toEqual([
      { key: "epochs", value: "15" },
      { key: "learning_rate", value: "0.000123456" },
    ]);
  });
});

describe("lossChartPoints()", () => {
  it("puts the lowest loss at the bottom and the highest at the top", () => {
    const { lines } = lossChartPoints([
      [2, 1],
      [1.5, 1.5],
    ]);
    expect(lines[0]).toBe("46,10 590,118");
    expect(lines[1]).toBe("46,64 590,64");
  });

  it("numbers one tick per epoch", () => {
    const { epochs } = lossChartPoints([[3, 2, 1]]);
    expect(epochs.map(({ label }) => label)).toEqual(["1", "2", "3"]);
  });

  it("labels every fifth epoch of 50", () => {
    const { epochs } = lossChartPoints([
      Array.from({ length: 50 }, (_, i) => i),
    ]);
    expect(epochs.map(({ label }) => label)).toEqual([
      "1",
      "6",
      "11",
      "16",
      "21",
      "26",
      "31",
      "36",
      "41",
      "46",
    ]);
  });

  it("gives distinct tick labels to a nearly flat loss", () => {
    const { ticks } = lossChartPoints([[0.5001, 0.5004]]);
    expect(new Set(ticks.map(({ label }) => label)).size).toBe(3);
  });
});

describe("datasetLink()", () => {
  it("picks the dataset among the derived_from links", () => {
    const dataset = {
      rel: "derived_from",
      href: "https://stac.example/collections/datasets/items/abc",
      title: "Freetown buildings",
    };
    const model = {
      links: [
        {
          rel: "derived_from",
          href: "https://stac.example/collections/base-models/items/dino",
        },
        dataset,
      ],
    } as unknown as BaseModelStacItem;
    expect(datasetLink(model)).toBe(dataset);
  });

  it("is undefined without a dataset link", () => {
    expect(datasetLink({} as BaseModelStacItem)).toBeUndefined();
  });
});

describe("splitMarkers()", () => {
  const square = (west: number, south: number) => ({
    type: "Polygon" as const,
    coordinates: [
      [
        [west, south],
        [west + 2, south],
        [west + 2, south + 2],
        [west, south + 2],
        [west, south],
      ],
    ],
  });

  it("puts one point at the centre of each split area, flagged for its split", () => {
    const markers = splitMarkers({
      type: "FeatureCollection",
      features: [
        {
          type: "Feature",
          properties: { "ml-aoi:split": "train" },
          geometry: square(10, 0),
        },
        {
          type: "Feature",
          properties: { "ml-aoi:split": "test" },
          geometry: square(14, 4),
        },
      ],
    });
    expect(markers.features).toEqual([
      {
        type: "Feature",
        properties: { train: 1, validate: 0, test: 0 },
        geometry: { type: "Point", coordinates: [11, 1] },
      },
      {
        type: "Feature",
        properties: { train: 0, validate: 0, test: 1 },
        geometry: { type: "Point", coordinates: [15, 5] },
      },
    ]);
  });
});

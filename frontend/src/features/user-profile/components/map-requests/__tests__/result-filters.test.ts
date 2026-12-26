import { featureFilter } from "@maplibre/maplibre-gl-style-spec";
import { describe, expect, it } from "vitest";
import {
  applyResultFilter,
  NO_RESULT_FILTER,
  type ResultFilter,
  resultFilterExpression,
  resultFilterOptions,
} from "@/features/user-profile/components/map-requests/result-filters";
import type { PredictionClassStyle } from "@/features/try-fair/utils/prediction-classes";

const STYLE: PredictionClassStyle = {
  property: "damage_class",
  colored: true,
  classes: [
    { value: 0, label: "No damage", color: "#00ff00", nodata: false },
    { value: 3, label: "Destroyed", color: "#ff0000", nodata: false },
    { value: -1, label: "No data", color: "#999999", nodata: true },
  ],
  variables: [
    {
      name: "damage_class",
      label: "damage class",
      isProbability: false,
      values: [0, 3, -1],
    },
    { name: "confidence", label: "confidence", isProbability: true },
    {
      name: "in_group",
      label: "in group",
      isProbability: false,
      values: ["yes", "no"],
    },
    { name: "osm_id", label: "osm id", isProbability: false },
  ],
};

const collection = (
  ...properties: Record<string, unknown>[]
): GeoJSON.FeatureCollection => ({
  type: "FeatureCollection",
  features: properties.map((props) => ({
    type: "Feature",
    geometry: { type: "Point", coordinates: [0, 0] },
    properties: props,
  })),
});

const ids = (fc: GeoJSON.FeatureCollection) =>
  fc.features.map((feature) => feature.properties?.id);

describe("resultFilterOptions", () => {
  it("offers a minimum for each 0 to 1 variable and toggles for declared values", () => {
    expect(resultFilterOptions(STYLE)).toEqual({
      thresholds: [{ name: "confidence", label: "confidence" }],
      choices: [
        {
          name: "damage_class",
          label: "class",
          options: [
            { value: 0, label: "No damage" },
            { value: 3, label: "Destroyed" },
          ],
        },
        {
          name: "in_group",
          label: "in group",
          options: [
            { value: "yes", label: "yes" },
            { value: "no", label: "no" },
          ],
        },
      ],
    });
  });

  it("gives no toggle to a variable with a single value", () => {
    const single = {
      ...STYLE,
      variables: [
        {
          name: "damage_class",
          label: "damage class",
          isProbability: false,
          values: [3],
        },
      ],
    };
    expect(resultFilterOptions(single).choices).toEqual([]);
  });

  it("offers nothing without a model style", () => {
    expect(resultFilterOptions(null)).toEqual({ thresholds: [], choices: [] });
  });
});

describe("applyResultFilter", () => {
  const results = collection(
    { id: "low", confidence: 0.2, damage_class: 0 },
    { id: "high", confidence: 0.9, damage_class: 3 },
    { id: "text", confidence: "0.7", damage_class: 0 },
    { id: "missing", damage_class: 3 },
  );

  it("hides features under the minimum, reading numbers written as text", () => {
    const shown = applyResultFilter(results, {
      minimums: { confidence: 0.5 },
      hidden: {},
    });
    expect(ids(shown)).toEqual(["high", "text", "missing"]);
  });

  it("hides features holding a hidden value", () => {
    const shown = applyResultFilter(results, {
      minimums: {},
      hidden: { damage_class: [3] },
    });
    expect(ids(shown)).toEqual(["low", "text"]);
  });

  it("hides values written as text or booleans", () => {
    const mixed = collection(
      { id: "text", damage_class: "3", in_group: true },
      { id: "number", damage_class: 0, in_group: false },
    );
    expect(
      ids(
        applyResultFilter(mixed, {
          minimums: {},
          hidden: { damage_class: [3] },
        }),
      ),
    ).toEqual(["number"]);
    expect(
      ids(
        applyResultFilter(mixed, {
          minimums: {},
          hidden: { in_group: [true] },
        }),
      ),
    ).toEqual(["number"]);
  });

  it("combines filters", () => {
    const shown = applyResultFilter(results, {
      minimums: { confidence: 0.5 },
      hidden: { damage_class: [0] },
    });
    expect(ids(shown)).toEqual(["high", "missing"]);
  });
});

describe("resultFilterExpression", () => {
  const shownBy = (filter: ResultFilter) => {
    const { filter: test } = featureFilter(
      resultFilterExpression(filter) ?? undefined,
      "layers[0].filter",
    );
    return (properties: Record<string, unknown>) =>
      test({ zoom: 14 }, { type: 3, properties, geometry: [] });
  };

  it("is null when the filter hides nothing", () => {
    expect(resultFilterExpression(NO_RESULT_FILTER)).toBeNull();
  });

  it.each([
    [{}, true],
    [{ confidence: null }, true],
    [{ confidence: "" }, true],
    [{ confidence: "abc" }, true],
    [{ confidence: "0.45" }, false],
    [{ confidence: 0.45 }, false],
    [{ confidence: 0.5 }, true],
    [{ confidence: 0.95 }, true],
  ])("with a 0.5 minimum confidence, shows %j: %s", (properties, shown) => {
    const isShown = shownBy({ minimums: { confidence: 0.5 }, hidden: {} });
    expect(isShown(properties)).toBe(shown);
  });

  it.each([
    [{ class: 1 }, false],
    [{ class: "1" }, false],
    [{ class: 2 }, true],
    [{}, true],
    [{ flag: true }, false],
    [{ flag: false }, true],
  ])("hiding class 1 and flag true, shows %j: %s", (properties, shown) => {
    const isShown = shownBy({
      minimums: {},
      hidden: { class: [1], flag: [true] },
    });
    expect(isShown(properties)).toBe(shown);
  });
});

import { expect, it } from "vitest";
import {
  classShares,
  labelClassRows,
  labelClassStyle,
} from "@/features/dataset-catalog/utils/classes";

const features = (property: string, values: (string | null)[]) =>
  values.map(
    (value) => ({ properties: { [property]: value } }) as GeoJSON.Feature,
  );

it("shares the labels out over their classes, most common first", () => {
  const trees = features("class", ["tree_group", "tree", "tree", "tree", null]);
  const style = labelClassStyle(
    [{ name: "class", classes: ["tree", "tree_group"] }],
    trees,
  );
  expect(
    classShares(style, trees).map(({ label, count, percent }) => [
      label,
      count,
      percent,
    ]),
  ).toEqual([
    ["Tree", 3, 75],
    ["Tree group", 1, 25],
  ]);
});

it("groups the classes after the sixth, and keeps OSM tags readable", () => {
  const values = ["a", "a", "b", "c", "d", "e", "f", "g", "h"];
  const roofs = features("roof:material", values);
  const shares = classShares(
    labelClassStyle(
      [
        { name: "building", classes: ["yes"] },
        { name: "roof:material", classes: [...new Set(values)] },
      ],
      roofs,
    ),
    roofs,
  );
  expect(shares).toHaveLength(7);
  expect(shares[0].label).toBe("roof:material=a");
  expect(shares[6]).toMatchObject({ label: "2 other classes", count: 2 });
});

it("has no shares for a model without classes", () => {
  expect(classShares(null, features("class", ["tree"]))).toEqual([]);
});

it.each([
  [undefined, 0],
  [[{ name: null, classes: ["1"] }], 0],
  [
    [
      { name: "building", classes: ["yes"] },
      { name: "roof", classes: ["tin", "tile"] },
    ],
    2,
  ],
  [[{ name: "building", classes: [..."abcdefghi"] }], 7],
])("knows the class rows before the labels load (%j)", (classes, rows) => {
  expect(labelClassRows(classes)).toBe(rows);
});

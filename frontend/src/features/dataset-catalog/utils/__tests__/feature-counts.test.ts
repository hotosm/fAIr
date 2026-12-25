import { expect, it } from "vitest";
import {
  catalogOrdering,
  ownerFilter,
} from "@/features/dataset-catalog/api/catalog";
import type { MapPoints } from "@/features/dataset-catalog/types";
import { featureCounts } from "@/features/dataset-catalog/utils/feature-counts";

it("counts the rows of each feature, most common first, then by name", () => {
  const points = {
    type: "FeatureCollection",
    features: ["trees", "roads", null, "buildings", "trees"].map(
      (category, id) => ({ properties: { id, title: "", category } }),
    ),
  } as MapPoints;

  expect(featureCounts(points)).toEqual([
    ["trees", 2],
    ["buildings", 1],
    ["roads", 1],
  ]);
});

it("breaks every sort by the newest row of that kind", () => {
  expect(catalogOrdering("training", "stars")).toBe(
    "-is_pinned,-star_count,-created_at",
  );
  expect(catalogOrdering("predictions", "newest")).toBe("-submitted_at");
  expect(catalogOrdering("training", "newest")).toBe("-created_at");
});

it("turns the Show choice into list filters", () => {
  expect(ownerFilter("all", 7)).toEqual({});
  expect(ownerFilter("mine", 7)).toEqual({ user: 7 });
  expect(ownerFilter("mine", undefined)).toEqual({});
  expect(ownerFilter("pinned", undefined)).toEqual({ is_pinned: true });
  expect(ownerFilter("public", 7)).toEqual({ visibility: "public" });
  expect(ownerFilter("private", 7)).toEqual({
    visibility: "private",
    listed: false,
  });
});

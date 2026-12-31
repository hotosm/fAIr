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

it("turns the Show and Visibility choices into list filters", () => {
  expect(ownerFilter("all", "all", 7)).toEqual({});
  expect(ownerFilter("mine", "all", 7)).toEqual({ user: 7 });
  expect(ownerFilter("mine", "all", undefined)).toEqual({});
  expect(ownerFilter("pinned", "all", undefined)).toEqual({ is_pinned: true });
  expect(ownerFilter("all", "public", 7)).toEqual({ visibility: "public" });
  expect(ownerFilter("mine", "private", 7)).toEqual({
    user: 7,
    visibility: "private",
    listed: false,
  });
});

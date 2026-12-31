import { expect, it } from "vitest";
import type { DatasetRow } from "@/features/dataset-catalog/types";
import { datasetEntry } from "@/features/dataset-catalog/utils/entries";

const savedImagery = (
  imagery: Record<string, string>,
  assetKeys: string[],
  visibility = "public",
) =>
  datasetEntry({
    visibility,
    imagery,
    user: {},
    assets: {},
    stac: {
      properties: {},
      assets: Object.fromEntries(
        assetKeys.map((key) => [key, { href: `https://files.example/${key}` }]),
      ),
    },
  } as unknown as DatasetRow).savedImagery;

it("links the saved copy of a single image", () => {
  expect(savedImagery({ image: "link" }, ["imagery_pmtiles"])).toEqual({
    imageryUrl: "pmtiles://https://files.example/imagery_pmtiles",
  });
});

it("keeps before and after copies on their own side", () => {
  expect(
    savedImagery({ post: "after", pre: "before" }, [
      "imagery_pmtiles_pre",
      "imagery_pmtiles_post",
    ]),
  ).toEqual({
    imageryUrl: "pmtiles://https://files.example/imagery_pmtiles_post",
    beforeImageryUrl: "pmtiles://https://files.example/imagery_pmtiles_pre",
  });
});

it.each([
  ["one image has no copy", { post: "a", pre: "b" }, ["imagery_pmtiles_pre"]],
  ["two images share one copy", { post: "a", pre: "b" }, ["imagery_pmtiles"]],
  ["the dataset has no copy", { image: "link" }, []],
])("has no saved imagery when %s", (_case, imagery, keys) => {
  expect(savedImagery(imagery as Record<string, string>, keys)).toBeUndefined();
});

it("has no saved imagery for a private dataset", () => {
  expect(
    savedImagery({ image: "link" }, ["imagery_pmtiles"], "private"),
  ).toBeUndefined();
});

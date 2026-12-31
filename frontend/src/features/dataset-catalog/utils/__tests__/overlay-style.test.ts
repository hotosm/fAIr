import { expect, it } from "vitest";
import { imagerySource } from "@/features/dataset-catalog/utils/overlay-style";

it("reads a PMTiles copy as one file and other links as tiles", () => {
  const copy = "pmtiles://https://files.example/imagery.pmtiles";
  const link = "https://tiles.example/{z}/{x}/{y}";
  expect(imagerySource(copy)).toEqual({
    type: "raster",
    tileSize: 256,
    url: copy,
  });
  expect(imagerySource(link)).toEqual({
    type: "raster",
    tileSize: 256,
    tiles: [link],
  });
});

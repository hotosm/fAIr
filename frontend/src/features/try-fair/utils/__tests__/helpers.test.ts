import { describe, expect, it } from "vitest";
import { featureCentroid } from "@/features/try-fair/utils/helpers";

const feature = (geometry: GeoJSON.Geometry): GeoJSON.Feature => ({
  type: "Feature",
  geometry,
  properties: {},
});

describe("featureCentroid for lines", () => {
  it("puts a line with an odd vertex count on its middle vertex", () => {
    expect(
      featureCentroid(
        feature({
          type: "LineString",
          coordinates: [
            [0, 0],
            [4, 2],
            [10, 0],
          ],
        }),
      ),
    ).toEqual([4, 2]);
  });

  it("puts a two-vertex line halfway along it", () => {
    expect(
      featureCentroid(
        feature({
          type: "LineString",
          coordinates: [
            [0, 0],
            [2, 4],
          ],
        }),
      ),
    ).toEqual([1, 2]);
  });

  it("puts a multi-line on the middle of its part with most vertices", () => {
    expect(
      featureCentroid(
        feature({
          type: "MultiLineString",
          coordinates: [
            [
              [0, 0],
              [1, 1],
            ],
            [
              [5, 5],
              [6, 6],
              [7, 5],
            ],
          ],
        }),
      ),
    ).toEqual([6, 6]);
  });

  it("has no point for an empty line", () => {
    expect(
      featureCentroid(feature({ type: "LineString", coordinates: [] })),
    ).toBeNull();
  });
});

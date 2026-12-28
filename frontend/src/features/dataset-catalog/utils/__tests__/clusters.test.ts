import { expect, it } from "vitest";
import { clusterPoints } from "@/features/dataset-catalog/utils/clusters";

it("places one point per feature, on the line for roads", () => {
  const geometries: (GeoJSON.Geometry | null)[] = [
    { type: "Point", coordinates: [1, 1] },
    {
      type: "LineString",
      coordinates: [
        [0, 0],
        [0, 4],
        [4, 4],
      ],
    },
    {
      type: "MultiLineString",
      coordinates: [
        [[0, 0]],
        [
          [5, 5],
          [6, 6],
        ],
      ],
    },
    {
      type: "Polygon",
      coordinates: [
        [
          [0, 0],
          [2, 0],
          [2, 2],
          [0, 2],
          [0, 0],
        ],
      ],
    },
    null,
  ];
  const { features } = clusterPoints({
    type: "FeatureCollection",
    features: geometries.map((geometry) => ({
      type: "Feature",
      geometry: geometry as GeoJSON.Geometry,
      properties: {},
    })),
  });
  expect(features.map(({ geometry }) => geometry.coordinates)).toEqual([
    [1, 1],
    [0, 4],
    [5.5, 5.5],
    [1, 1],
  ]);
});

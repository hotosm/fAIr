import { describe, expect, it } from "vitest";
import { parseAOIGeoJSON } from "@/features/try-fair/utils/aoi-file";

const polygon = {
  type: "Polygon",
  coordinates: [
    [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 0],
    ],
  ],
};
const multiPolygon = {
  type: "MultiPolygon",
  coordinates: [polygon.coordinates],
};

describe("parseAOIGeoJSON", () => {
  it("takes the first polygon of a FeatureCollection, keeping its id and properties", () => {
    const area = parseAOIGeoJSON(
      JSON.stringify({
        type: "FeatureCollection",
        features: [
          {
            type: "Feature",
            properties: {},
            geometry: { type: "Point", coordinates: [0, 0] },
          },
          {
            type: "Feature",
            id: 7,
            properties: { name: "a" },
            geometry: polygon,
          },
        ],
      }),
    );
    expect(area).toMatchObject({
      id: 7,
      properties: { name: "a", mode: "polygon" },
      geometry: polygon,
    });
  });

  it("reads a polygon Feature and a bare MultiPolygon, giving each an id", () => {
    const feature = parseAOIGeoJSON(
      JSON.stringify({ type: "Feature", properties: {}, geometry: polygon }),
    );
    expect(feature?.geometry).toEqual(polygon);
    expect(feature?.id).toBeTruthy();
    expect(parseAOIGeoJSON(JSON.stringify(multiPolygon))?.geometry).toEqual(
      multiPolygon,
    );
  });

  it("returns null without a polygon and throws on text that isn't JSON", () => {
    expect(
      parseAOIGeoJSON(JSON.stringify({ type: "Point", coordinates: [0, 0] })),
    ).toBeNull();
    expect(() => parseAOIGeoJSON("not json")).toThrow();
  });
});

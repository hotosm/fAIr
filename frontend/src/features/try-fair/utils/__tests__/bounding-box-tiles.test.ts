import { describe, expect, it } from "vitest";
import { countBoundingBoxTiles } from "@/features/try-fair/utils/tile-math";

const square = (west: number, south: number, east: number, north: number) => [
  [
    [west, south],
    [east, south],
    [east, north],
    [west, north],
    [west, south],
  ],
];

describe("countBoundingBoxTiles", () => {
  it("counts the tiles of a polygon's bounding box at its zoom", () => {
    const geometry = {
      type: "Polygon" as const,
      coordinates: square(85.1, 27.9, 85.2, 28),
    };
    expect(countBoundingBoxTiles(geometry, 19)).toBe(24_402);
    expect(countBoundingBoxTiles(geometry, 20)).toBe(96_652);
  });

  it("adds each MultiPolygon part's own box instead of one box around all parts", () => {
    const geometry = {
      type: "MultiPolygon" as const,
      coordinates: [square(85.1, 27.9, 85.2, 28), square(86.1, 27.9, 86.2, 28)],
    };
    expect(countBoundingBoxTiles(geometry, 19)).toBe(48_638);
  });
});

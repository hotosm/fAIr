import bbox from "@turf/bbox";
import { describe, expect, it } from "vitest";
import {
  imageryMask,
  isEmptyPixel,
  traceFootprint,
} from "@/features/try-fair/utils/imagery-footprint";

const IMAGERY = [120, 90, 60, 255];
const WHITE = [255, 255, 255, 255];
const BLACK = [0, 0, 0, 255];

const render = (rows: string[]) =>
  rows.flatMap((row) =>
    [...row].flatMap((cell) =>
      cell === "#" ? IMAGERY : cell === "w" ? WHITE : [0, 0, 0, 0],
    ),
  );

const maskOf = (rows: string[]) =>
  Array.from(imageryMask(render(rows), rows[0].length, rows.length));

describe("isEmptyPixel", () => {
  it.each([
    ["white", WHITE, true],
    ["black", BLACK, true],
    ["transparent", [120, 90, 60, 0], true],
    ["near white", [245, 245, 245, 255], true],
    ["near black", [10, 10, 10, 255], true],
    ["a bright pixel with one darker band", [244, 245, 245, 255], false],
    ["a dark pixel with one lighter band", [11, 10, 10, 255], false],
    ["pale yellow", [250, 250, 200, 255], false],
  ])("treats %s as %s", (_name, [red, green, blue, alpha], empty) => {
    expect(isEmptyPixel(red, green, blue, alpha)).toBe(empty);
  });
});

describe("imageryMask", () => {
  it("drops the empty margin but keeps a white roof inside the imagery", () => {
    expect(maskOf(["wwwww", "w###w", "w#w#w", "w###w", "wwwww"])).toEqual([
      0, 0, 0, 0, 0, 0, 1, 1, 1, 0, 0, 1, 1, 1, 0, 0, 1, 1, 1, 0, 0, 0, 0, 0, 0,
    ]);
  });

  it("drops a white bay that reaches the edge through transparent pixels", () => {
    expect(maskOf(["#.#", "#w#", "###"])).toEqual([1, 0, 1, 1, 0, 1, 1, 1, 1]);
  });
});

describe("traceFootprint", () => {
  // Imagery pixels in the half-open rectangle [x0, x1) by [y0, y1) of a width by height mask.
  const block = (width: number, height: number, [x0, y0, x1, y1]: number[]) => {
    const mask = new Uint8Array(width * height);
    for (let y = y0; y < y1; y++) mask.fill(1, y * width + x0, y * width + x1);
    return mask;
  };

  it("places the outline 3 pixels inside the imagery, in lon/lat", () => {
    const topRight = block(40, 30, [20, 0, 40, 10]);
    const footprint = traceFootprint(topRight, 40, 30, [0, 0, 40, 30]);
    expect(bbox(footprint!.geometry)).toEqual([23, 23, 37, 27]);
  });

  it("keeps every outline edge on the imagery after simplifying", () => {
    const size = 60;
    const mask = new Uint8Array(size * size);
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) {
        const angle = Math.atan2(y - 30, x - 30);
        const radius = 20 + 8 * Math.sin(9 * angle);
        if (Math.hypot(x - 30, y - 30) < radius) mask[y * size + x] = 1;
      }
    const footprint = traceFootprint(mask, size, size, [0, 0, size, size]);
    const rings = footprint!.geometry.coordinates.flat();
    expect(rings.length).toBeGreaterThan(0);
    for (const ring of rings)
      for (let index = 1; index < ring.length; index++) {
        const [[lon0, lat0], [lon1, lat1]] = [ring[index - 1], ring[index]];
        for (let step = 0; step <= 10; step++) {
          const x = lon0 + ((lon1 - lon0) * step) / 10;
          const y = size - (lat0 + ((lat1 - lat0) * step) / 10);
          expect(mask[Math.floor(y) * size + Math.floor(x)]).toBe(1);
        }
      }
  });

  it("centres a long image in its middle, not at one end", () => {
    const full = block(40, 20, [0, 0, 40, 20]);
    const [lon, lat] = traceFootprint(full, 40, 20, [0, 0, 40, 20])!.center;
    expect(Math.abs(lon - 20)).toBeLessThanOrEqual(0.5);
    expect(Math.abs(lat - 10)).toBeLessThanOrEqual(0.5);
  });

  it("centres on the point deepest inside the imagery", () => {
    const topLeft = block(40, 30, [0, 0, 12, 12]);
    expect(traceFootprint(topLeft, 40, 30, [0, 0, 40, 30])!.center).toEqual([
      5.5, 24.5,
    ]);
  });

  it("drops specks thinner than the inset", () => {
    const mask = block(40, 30, [0, 0, 20, 30]);
    mask[15 * 40 + 30] = 1;
    const footprint = traceFootprint(mask, 40, 30, [0, 0, 40, 30]);
    expect(footprint!.geometry.coordinates).toHaveLength(1);
  });

  it("drops parts under 1% of the largest", () => {
    const mask = block(60, 60, [0, 0, 40, 60]);
    for (let y = 20; y < 28; y++) mask.fill(1, y * 60 + 48, y * 60 + 56);
    const footprint = traceFootprint(mask, 60, 60, [0, 0, 60, 60]);
    expect(footprint!.geometry.coordinates).toHaveLength(1);
  });

  it("returns null when there is no imagery", () => {
    expect(traceFootprint(new Uint8Array(16), 4, 4, [0, 0, 4, 4])).toBeNull();
  });
});

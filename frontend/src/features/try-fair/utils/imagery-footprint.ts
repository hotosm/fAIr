import area from "@turf/area";
import simplify from "@turf/simplify";
import { contours } from "d3-contour";
import { BBOX } from "@/types";

/** The part of an image that holds imagery. */
export type ImageryFootprint = {
  geometry: GeoJSON.MultiPolygon;
  /** The point deepest inside the imagery, to centre the map on. */
  center: [number, number];
};

// Simplifying by less than the inset keeps the outline inside the imagery's edge.
const INSET_PIXELS = 3;
const SIMPLIFY_PIXELS = 1;
// Parts smaller than this share of the largest are slivers split off by the inset.
const MIN_PART_SHARE = 0.01;

/** Transparent, near-white or near-black: the colours images use for their empty margin. */
export const isEmptyPixel = (
  red: number,
  green: number,
  blue: number,
  alpha: number,
) =>
  alpha === 0 ||
  (red >= 245 && green >= 245 && blue >= 245) ||
  (red <= 10 && green <= 10 && blue <= 10);

/** 1 for imagery, 0 for empty pixels connected to the edge; empty patches inside, such as white roofs, stay imagery. */
export const imageryMask = (
  rgba: ArrayLike<number>,
  width: number,
  height: number,
): Uint8Array => {
  const mask = new Uint8Array(width * height).fill(1);
  const isEmpty = (index: number) =>
    isEmptyPixel(
      rgba[index * 4],
      rgba[index * 4 + 1],
      rgba[index * 4 + 2],
      rgba[index * 4 + 3],
    );
  const queue: number[] = [];
  const visit = (index: number) => {
    if (mask[index] === 1 && isEmpty(index)) {
      mask[index] = 0;
      queue.push(index);
    }
  };
  for (let x = 0; x < width; x++) {
    visit(x);
    visit((height - 1) * width + x);
  }
  for (let y = 0; y < height; y++) {
    visit(y * width);
    visit(y * width + width - 1);
  }
  while (queue.length > 0) {
    const index = queue.pop()!;
    const x = index % width;
    if (x > 0) visit(index - 1);
    if (x < width - 1) visit(index + 1);
    if (index >= width) visit(index - width);
    if (index < (height - 1) * width) visit(index + width);
  }
  return mask;
};

// Each pixel's distance to the nearest empty pixel or the image edge, by a two-pass chamfer.
const distanceToEmpty = (
  mask: Uint8Array,
  width: number,
  height: number,
): Float64Array => {
  const distance = new Float64Array(width * height);
  const at = (x: number, y: number) =>
    x < 0 || y < 0 || x >= width || y >= height ? 0 : distance[y * width + x];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (mask[y * width + x] === 0) continue;
      distance[y * width + x] = Math.min(
        at(x - 1, y) + 1,
        at(x, y - 1) + 1,
        at(x - 1, y - 1) + Math.SQRT2,
        at(x + 1, y - 1) + Math.SQRT2,
      );
    }
  }
  for (let y = height - 1; y >= 0; y--) {
    for (let x = width - 1; x >= 0; x--) {
      if (mask[y * width + x] === 0) continue;
      distance[y * width + x] = Math.min(
        distance[y * width + x],
        at(x + 1, y) + 1,
        at(x, y + 1) + 1,
        at(x + 1, y + 1) + Math.SQRT2,
        at(x - 1, y + 1) + Math.SQRT2,
      );
    }
  }
  return distance;
};

// The deepest pixels of a long image form a ridge; of those, take the one nearest the imagery's centroid.
const deepestNearCentroid = (
  mask: Uint8Array,
  distance: Float64Array,
  width: number,
) => {
  let maxDistance = 0;
  let sumX = 0;
  let sumY = 0;
  let count = 0;
  mask.forEach((value, index) => {
    if (value === 0) return;
    maxDistance = Math.max(maxDistance, distance[index]);
    sumX += index % width;
    sumY += Math.floor(index / width);
    count += 1;
  });
  let best = 0;
  let bestSquared = Infinity;
  distance.forEach((value, index) => {
    if (value < maxDistance - 1) return;
    const squared =
      ((index % width) - sumX / count) ** 2 +
      (Math.floor(index / width) - sumY / count) ** 2;
    if (squared < bestSquared) {
      bestSquared = squared;
      best = index;
    }
  });
  return best;
};

/** Outlines the imagery in a mask rendered over `bbox` in EPSG:4326; null when it holds no imagery. */
export const traceFootprint = (
  mask: Uint8Array,
  width: number,
  height: number,
  [west, south, east, north]: BBOX,
): ImageryFootprint | null => {
  const distance = distanceToEmpty(mask, width, height);
  const inner = Array.from(distance, (value) => (value > INSET_PIXELS ? 1 : 0));
  const [outline] = contours().size([width, height]).thresholds([0.5])(inner);
  const toLonLat = ([x, y]: number[]): [number, number] => [
    west + (x / width) * (east - west),
    north - (y / height) * (north - south),
  ];
  const parts = outline.coordinates.map((polygon) =>
    simplify(
      { type: "Polygon", coordinates: polygon },
      { tolerance: SIMPLIFY_PIXELS, highQuality: true },
    ).coordinates.map((ring) => ring.map(toLonLat)),
  );
  const areas = parts.map((coordinates) =>
    area({ type: "Polygon", coordinates }),
  );
  const largest = Math.max(0, ...areas);
  if (largest === 0) return null;
  const deepest = deepestNearCentroid(mask, distance, width);
  return {
    geometry: {
      type: "MultiPolygon",
      coordinates: parts.filter(
        (_, index) => areas[index] >= largest * MIN_PART_SHARE,
      ),
    },
    center: toLonLat([
      (deepest % width) + 0.5,
      Math.floor(deepest / width) + 0.5,
    ]),
  };
};

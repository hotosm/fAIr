import type { MapPoints } from "@/features/dataset-catalog/types";

export const featureCounts = (
  points: MapPoints | undefined,
): [string, number][] => {
  const counts = new Map<string, number>();
  for (const { properties } of points?.features ?? []) {
    if (properties.category)
      counts.set(
        properties.category,
        (counts.get(properties.category) ?? 0) + 1,
      );
  }
  return [...counts].sort(
    ([slugA, countA], [slugB, countB]) =>
      countB - countA || slugA.localeCompare(slugB),
  );
};

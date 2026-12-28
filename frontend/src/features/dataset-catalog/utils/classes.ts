import { upperFirst } from "@/features/try-fair/utils/model-input-names";
import type { DatasetStacItem } from "@/features/dataset-catalog/types";
import type { PredictionClassStyle } from "@/features/try-fair/utils/prediction-classes";

const CLASS_COLORS = [
  "#d63f40",
  "#f2a33a",
  "#2f7fd1",
  "#43a047",
  "#8e5bd0",
  "#00897b",
];
const OTHER_COLOR = "#687075";
const GENERIC_PROPERTIES = new Set(["class", "label", "category", "type"]);

export type ClassShare = {
  label: string;
  color: string;
  count: number;
  percent: number;
};

const valueCounts = (features: GeoJSON.Feature[], property: string) => {
  const counts = new Map<string | number, number>();
  features.forEach(({ properties }) => {
    const value = properties?.[property];
    if (value != null) counts.set(value, (counts.get(value) ?? 0) + 1);
  });
  return counts;
};

const className = (property: string, value: string): string => {
  if (!GENERIC_PROPERTIES.has(property)) return `${property}=${value}`;
  return upperFirst(value.replace(/_/g, " "));
};

/** Rows to keep for the classes before the labels load, capped like classShares. */
export const labelClassRows = (
  labelClasses: DatasetStacItem["properties"]["label:classes"] = [],
): number => {
  const counts = labelClasses
    .filter(({ name }) => name !== null)
    .map(({ classes }) => classes.length);
  return Math.min(Math.max(0, ...counts), CLASS_COLORS.length + 1);
};

/** Colours the labels by the property with the most classes; the six most common get their own colour. */
export const labelClassStyle = (
  labelClasses: DatasetStacItem["properties"]["label:classes"] = [],
  features: GeoJSON.Feature[],
): PredictionClassStyle | null => {
  const named = labelClasses.filter(({ name }) => name !== null);
  const [main] = named.sort((a, b) => b.classes.length - a.classes.length);
  if (!main) return null;
  const property = main.name!;
  const counts = valueCounts(features, property);
  const values = [...counts].sort(([, a], [, b]) => b - a);
  if (!values.length) return null;
  return {
    property,
    colored: true,
    variables: [],
    classes: values.map(([value], index) => ({
      value,
      label: className(property, String(value)),
      color: CLASS_COLORS[index] ?? OTHER_COLOR,
      nodata: false,
    })),
  };
};

/** How the features split over the classes, most common first; classes without a colour share one row. */
export const classShares = (
  style: PredictionClassStyle | null,
  features: GeoJSON.Feature[],
): ClassShare[] => {
  if (!style?.property || !style.colored) return [];
  const counts = valueCounts(features, style.property);
  const total = [...counts.values()].reduce((sum, count) => sum + count, 0);
  const rows = style.classes
    .map(({ value, label, color }) => ({
      label,
      color,
      count: counts.get(value) ?? 0,
    }))
    .filter(({ count }) => count > 0)
    .sort((a, b) => b.count - a.count);
  const own = rows.filter(({ color }) => color !== OTHER_COLOR);
  const others = rows.filter(({ color }) => color === OTHER_COLOR);
  if (others.length) {
    own.push({
      label: `${others.length} other ${others.length === 1 ? "class" : "classes"}`,
      color: OTHER_COLOR,
      count: others.reduce((sum, { count }) => sum + count, 0),
    });
  }
  return own.map((row) => ({ ...row, percent: (row.count / total) * 100 }));
};

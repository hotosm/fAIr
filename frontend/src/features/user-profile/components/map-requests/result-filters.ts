import type { ExpressionSpecification } from "maplibre-gl";
import type { PredictionClassStyle } from "@/features/try-fair/utils/prediction-classes";

/** What the result map hides: features under a variable's minimum, or holding a hidden value. */
export type ResultFilter = {
  minimums: Record<string, number>;
  hidden: Record<string, (string | number | boolean)[]>;
};

export const NO_RESULT_FILTER: ResultFilter = { minimums: {}, hidden: {} };

export type ResultFilterOptions = {
  thresholds: { name: string; label: string }[];
  choices: {
    name: string;
    label: string;
    options: { value: string | number | boolean; label: string }[];
  }[];
};

/** Filters the model's STAC item allows: a minimum per 0 to 1 variable, and a toggle per declared value. */
export const resultFilterOptions = (
  style: PredictionClassStyle | null,
): ResultFilterOptions => {
  if (!style) return { thresholds: [], choices: [] };
  const classes = new Map(style.classes.map((item) => [item.value, item]));
  return {
    thresholds: style.variables
      .filter((variable) => variable.isProbability)
      .map(({ name, label }) => ({ name, label })),
    choices: style.variables
      .filter((variable) => variable.values?.length)
      .map(({ name, label, values }) => ({
        name,
        label: name === style.property ? "class" : label,
        options: values!
          .filter((value) => !classes.get(value as number)?.nodata)
          .map((value) => ({
            value,
            label:
              name === style.property
                ? (classes.get(value as number)?.label ?? String(value))
                : String(value),
          })),
      }))
      // A single value can only hide everything, so it gets no toggle.
      .filter((choice) => choice.options.length > 1),
  };
};

/** Features that pass the filter; a feature without a value for a variable is never hidden by it. */
export const applyResultFilter = (
  predictions: GeoJSON.FeatureCollection,
  filter: ResultFilter,
): GeoJSON.FeatureCollection => {
  const minimums = Object.entries(filter.minimums).filter(([, min]) => min > 0);
  const hidden = Object.entries(filter.hidden).filter(
    ([, values]) => values.length,
  );
  if (!minimums.length && !hidden.length) return predictions;
  return {
    ...predictions,
    features: predictions.features.filter((feature) => {
      const properties = feature.properties ?? {};
      return (
        minimums.every(([name, min]) => {
          const value = properties[name];
          // Some models write numbers as text, such as "0.45".
          const number = value == null || value === "" ? NaN : Number(value);
          return Number.isNaN(number) || number >= min;
        }) &&
        hidden.every(
          ([name, values]) =>
            !values.some((value) => String(value) === String(properties[name])),
        )
      );
    }),
  };
};

/** `applyResultFilter` as a MapLibre filter, for results drawn from tiles; null when nothing is hidden. */
export const resultFilterExpression = (
  filter: ResultFilter,
): ExpressionSpecification | null => {
  const minimums = Object.entries(filter.minimums).filter(([, min]) => min > 0);
  const hidden = Object.entries(filter.hidden).filter(
    ([, values]) => values.length,
  );
  if (!minimums.length && !hidden.length) return null;
  return [
    "all",
    ...minimums.map(
      ([name, min]): ExpressionSpecification => [
        "any",
        ["!", ["has", name]],
        ["==", ["get", name], null],
        ["==", ["get", name], ""],
        // Text that is not a number converts to the fallback, so it stays shown.
        [">=", ["to-number", ["get", name], Number.MAX_VALUE], min],
      ],
    ),
    ...hidden.map(
      ([name, values]): ExpressionSpecification => [
        "!",
        [
          "in",
          ["to-string", ["get", name]],
          ["literal", values.map((value) => String(value))],
        ],
      ],
    ),
  ];
};

import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Map } from "maplibre-gl";
import { TryFairMapOutputType } from "@/enums/try-fair";
import { TryFairPredictionsLayer } from "@/features/try-fair/components/map/try-fair-prediction-results";
import {
  buildClassColorExpression,
  DEFAULT_PREDICTION_COLOR,
  type PredictionClassStyle,
} from "@/features/try-fair/utils/prediction-classes";
import { setShowHoverDetails } from "@/features/try-fair/hooks/use-show-hover-details";

vi.mock("@/features/try-fair/hooks/use-try-fair-params", () => ({
  useTryFairParams: () => ({ mappingMode: "advanced" }),
}));
vi.mock("@/app/providers/auth-provider", () => ({
  useAuth: () => ({ isAuthenticated: true }),
}));

const predictions: GeoJSON.FeatureCollection = {
  type: "FeatureCollection",
  features: [
    {
      type: "Feature",
      geometry: {
        type: "Polygon",
        coordinates: [
          [
            [0, 0],
            [1, 0],
            [1, 1],
            [0, 0],
          ],
        ],
      },
      properties: { damage_class: 3 },
    },
  ],
};

const damageStyle: PredictionClassStyle = {
  property: "damage_class",
  colored: true,
  variables: [],
  classes: [
    { value: 0, label: "No damage", color: "#43a047", nodata: false },
    { value: 3, label: "Destroyed", color: "#e53935", nodata: false },
  ],
};

const fakeMap = () => {
  const layers: {
    id: string;
    source?: string;
    filter?: unknown;
    paint?: Record<string, unknown>;
  }[] = [];
  const map = {
    getStyle: () => ({}),
    getLayer: () => undefined,
    getSource: () => undefined,
    removeLayer: vi.fn(),
    removeSource: vi.fn(),
    addSource: vi.fn(),
    addLayer: (layer: { id: string; paint?: Record<string, unknown> }) =>
      layers.push(layer),
    on: vi.fn(),
    off: vi.fn(),
    getCanvas: () => ({ style: {} }),
  };
  return { map: map as unknown as Map, layers };
};

const outlineColor = (classStyle: PredictionClassStyle | null) => {
  const { map, layers } = fakeMap();
  render(
    <TryFairPredictionsLayer
      map={map}
      predictions={predictions}
      predictionBBox={[0, 0, 1, 1]}
      outputType={TryFairMapOutputType.POLYGON}
      classStyle={classStyle}
    />,
  );
  return layers.find((layer) => layer.id === "try-fair-predictions-outline")
    ?.paint?.["line-color"];
};

describe("TryFairPredictionsLayer polygon outline", () => {
  afterEach(cleanup);

  it("uses the class colours when the model declares them", () => {
    expect(outlineColor(damageStyle)).toEqual(
      buildClassColorExpression(damageStyle),
    );
  });

  it("keeps the default prediction colour without class colours", () => {
    expect(outlineColor(null)).toBe(DEFAULT_PREDICTION_COLOR);
  });
});

describe("TryFairPredictionsLayer polygon view", () => {
  afterEach(() => {
    cleanup();
    setShowHoverDetails(true);
  });

  it("draws point features as circles from the same source", () => {
    const { map, layers } = fakeMap();
    render(
      <TryFairPredictionsLayer
        map={map}
        predictions={predictions}
        predictionBBox={[0, 0, 1, 1]}
        outputType={TryFairMapOutputType.POLYGON}
        classStyle={null}
      />,
    );
    const circle = layers.find(
      (layer) => layer.id === "try-fair-predictions-circle",
    );
    expect(circle?.source).toBe("try-fair-predictions");
    expect(circle?.filter).toEqual(["==", ["geometry-type"], "Point"]);
  });

  it("fills only polygon features in the polygon view", () => {
    const { map, layers } = fakeMap();
    render(
      <TryFairPredictionsLayer
        map={map}
        predictions={predictions}
        predictionBBox={[0, 0, 1, 1]}
        outputType={TryFairMapOutputType.POLYGON}
        classStyle={null}
      />,
    );
    const fill = layers.find(
      (layer) => layer.id === "try-fair-predictions-fill",
    );
    expect(fill?.filter).toEqual(["==", ["geometry-type"], "Polygon"]);
  });

  it("shows feature details for polygons and points", () => {
    const { map } = fakeMap();
    render(
      <TryFairPredictionsLayer
        map={map}
        predictions={predictions}
        predictionBBox={[0, 0, 1, 1]}
        outputType={TryFairMapOutputType.POLYGON}
        classStyle={damageStyle}
      />,
    );
    expect(map.on).toHaveBeenCalledWith(
      "mousemove",
      ["try-fair-predictions-fill", "try-fair-predictions-circle"],
      expect.any(Function),
    );
  });

  it("shows no feature details when the user turned hover details off", () => {
    setShowHoverDetails(false);
    const { map } = fakeMap();
    render(
      <TryFairPredictionsLayer
        map={map}
        predictions={predictions}
        predictionBBox={[0, 0, 1, 1]}
        outputType={TryFairMapOutputType.POLYGON}
        classStyle={damageStyle}
      />,
    );
    expect(map.on).not.toHaveBeenCalledWith(
      "mousemove",
      ["try-fair-predictions-fill", "try-fair-predictions-circle"],
      expect.any(Function),
    );
  });
});

describe("TryFairPredictionsLayer points view", () => {
  afterEach(cleanup);

  it("draws each feature as one point, without its polygon", () => {
    const { map, layers } = fakeMap();
    render(
      <TryFairPredictionsLayer
        map={map}
        predictions={predictions}
        predictionBBox={[0, 0, 1, 1]}
        outputType={TryFairMapOutputType.POINTS}
        classStyle={null}
      />,
    );
    expect(layers.map((layer) => layer.id)).toEqual([
      "try-fair-predictions-circle",
    ]);
    expect(layers[0].source).toBe("try-fair-predictions-points");
  });
});

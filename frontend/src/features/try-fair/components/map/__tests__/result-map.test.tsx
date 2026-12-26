import { cleanup, render, screen } from "@testing-library/react";
import type { Map } from "maplibre-gl";
import type { ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { TryFairMapOutputType } from "@/enums";
import type { LegendItem } from "@/features/start-mapping/components/map/legend-control";
import { ResultMap } from "@/features/try-fair/components/map/result-map";

vi.mock("@/components/map", () => ({
  MapComponent: ({ children }: { children: ReactNode }) => <>{children}</>,
  MapButtons: () => null,
}));
vi.mock(
  "@/features/try-fair/components/map/try-fair-prediction-results",
  () => ({ TryFairPredictionsLayer: () => <i data-testid="features" /> }),
);
const screenSize = vi.hoisted(() => ({ isSmallViewport: false }));
vi.mock("@/hooks/use-screen-size", () => ({ default: () => screenSize }));

const renderMap = (legendItems?: LegendItem[], map: Map | null = {} as Map) =>
  render(
    <ResultMap
      map={map}
      mapContainerRef={{ current: null }}
      predictions={{
        type: "FeatureCollection",
        features: [
          {
            type: "Feature",
            geometry: { type: "Point", coordinates: [0, 0] },
            properties: {},
          },
        ],
      }}
      predictionBBox={null}
      outputType={TryFairMapOutputType.POLYGON}
      swipe={{}}
      legendItems={legendItems}
      imagery={<i data-testid="imagery" />}
    >
      <i data-testid="over" />
    </ResultMap>,
  );

afterEach(() => {
  cleanup();
  screenSize.isSmallViewport = false;
});

it("counts the features in the legend unless rows are given", () => {
  renderMap();
  expect(screen.getByText("1 feature detected")).toBeVisible();
  cleanup();
  renderMap([
    { label: "Building (2)", fillColor: "#d63f40", fillOpacity: 0.3 },
  ]);
  expect(screen.getByText("Building (2)")).toBeVisible();
  expect(screen.queryByText("1 feature detected")).toBeNull();
  cleanup();
  renderMap([]);
  expect(screen.queryByText("Legend")).toBeNull();
});

it("leaves the legend out on phones", () => {
  screenSize.isSmallViewport = true;
  renderMap();
  expect(screen.queryByText("1 feature detected")).toBeNull();
});

it("adds the legend once the map is there, so the before image stays on top", () => {
  renderMap(undefined, null);
  expect(screen.queryByText("1 feature detected")).toBeNull();
});

it("draws the features over the imagery and under the children", () => {
  renderMap();
  const order = screen.getAllByTestId(/imagery|features|over/);
  expect(order.map(({ dataset }) => dataset.testid)).toEqual([
    "imagery",
    "features",
    "over",
  ]);
});

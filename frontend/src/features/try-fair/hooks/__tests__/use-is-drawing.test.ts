import { act, renderHook } from "@testing-library/react";
import type { Map } from "maplibre-gl";
import { expect, it } from "vitest";
import { useIsDrawing } from "@/features/try-fair/hooks/use-is-drawing";

const FEATURES: GeoJSON.FeatureCollection = {
  type: "FeatureCollection",
  features: [
    {
      type: "Feature",
      geometry: { type: "Point", coordinates: [0, 0] },
      properties: {},
    },
  ],
};

it.each([
  ["try-fair-predictions", undefined],
  ["try-fair-predictions-points", undefined],
  ["clusters", "clusters"],
])("draws until %s is loaded, and only the first time", (source, extra) => {
  let isLoaded = false;
  let onSourceData = () => {};
  const map = {
    on: (_: string, listener: () => void) => {
      onSourceData = listener;
      return { unsubscribe: () => {} };
    },
    getSource: (id: string) => id === source,
    isSourceLoaded: () => isLoaded,
  } as unknown as Map;
  const { result, rerender } = renderHook(
    ({ features }) => useIsDrawing(map, features, extra),
    { initialProps: { features: FEATURES } },
  );
  act(() => onSourceData());
  expect(result.current).toBe(true);

  isLoaded = true;
  act(() => onSourceData());
  expect(result.current).toBe(false);

  rerender({ features: { ...FEATURES, features: [] } });
  rerender({ features: FEATURES });
  expect(result.current).toBe(false);
});

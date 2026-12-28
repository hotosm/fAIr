import { expect, it, vi } from "vitest";
import { createImageryMap } from "@/features/try-fair/components/imagery/imagery-modal-map.layers";

const MapLibreMap = vi.hoisted(() => vi.fn());
vi.mock("maplibre-gl", async (original) => ({
  ...(await original<object>()),
  addProtocol: vi.fn(),
  Map: MapLibreMap,
}));

it("draws the imagery picker on HOT's basemap and keeps its attribution control", () => {
  createImageryMap(document.createElement("div"));

  const options = MapLibreMap.mock.calls[0][0];
  expect(options.style).toBe("https://map-style.hotosm.org/style.json");
  expect(options.attributionControl).not.toBe(false);
});

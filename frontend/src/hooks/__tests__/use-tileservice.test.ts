import { TMS_LAYER_ID } from "@/config";
import { useTileServiceLayer } from "@/hooks/use-tileservice";
import { renderHook, waitFor } from "@testing-library/react";
import type { Map } from "maplibre-gl";
import { describe, expect, it, vi } from "vitest";

const mapWithLayers = (layers: { id: string; type: string }[]) => {
  const addLayer = vi.fn();
  const map = {
    getStyle: () => ({ layers }),
    getSource: vi.fn(),
    getLayer: vi.fn(),
    addSource: vi.fn(),
    addLayer,
    removeLayer: vi.fn(),
    removeSource: vi.fn(),
    on: vi.fn(),
    off: vi.fn(),
  } as unknown as Map;
  return { map, addLayer };
};

describe("useTileServiceLayer", () => {
  it("puts the imagery under results already on the map", async () => {
    const { map, addLayer } = mapWithLayers([
      { id: "background", type: "background" },
      { id: "simple-tiles", type: "raster" },
      { id: "try-fair-predictions-fill", type: "fill" },
    ]);

    renderHook(() =>
      useTileServiceLayer({
        map,
        tileServiceURL: "https://tiles.example.org/{z}/{x}/{y}.png",
        addLayerToMap: true,
      }),
    );

    await waitFor(() =>
      expect(addLayer).toHaveBeenCalledWith(
        expect.objectContaining({ id: TMS_LAYER_ID }),
        "try-fair-predictions-fill",
      ),
    );
  });
});

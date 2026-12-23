import { renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useTryFairImagery } from "@/features/try-fair/hooks/use-try-fair-imagery";
import type { BaseModelStacItem } from "@/features/try-fair/api/stac";
import { ImagerySource, ModelType, TileServiceType } from "@/enums";
import { useStartMappingStore } from "@/features/try-fair/utils/start-mapping-store";
import { useTileservice } from "@/hooks/use-tileservice";
import { useOAMItem } from "@/features/try-fair/hooks/use-oam-item";

vi.mock("@/hooks/use-tileservice", () => ({
  useTileservice: vi.fn(() => ({
    tileserverURL: "https://tiles.example.com/{z}/{x}/{y}.png",
    setTileserverURL: vi.fn(),
    setTileServiceType: vi.fn(),
    loading: false,
    tileJSONMetadata: null,
    tileServiceTypeValidity: { valid: true },
  })),
}));

vi.mock("../use-oam-item", () => ({
  useOAMItem: vi.fn(() => ({ item: null, loading: false, error: false })),
}));

describe("useTryFairImagery", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useStartMappingStore.setState({
      currentModelType: ModelType.DEMO,
      selectedImagery: null,
    });
  });

  it("gives no imagery center in DEMO mode with no model", () => {
    const { result, unmount } = renderHook(() =>
      useTryFairImagery({
        selectedModel: null,
        mode: ModelType.DEMO,
        imageryUrl: null,
        imageryTileServiceType: null,
        oamItemId: null,
      }),
    );

    expect(result.current.currentModelType).toBe(ModelType.DEMO);
    expect(result.current.imageryCenter).toBeUndefined();
    expect(result.current.imageryBounds).toBeNull();
    unmount();
  });

  it("should use the selected model's fair:preview center if available", () => {
    const mockModel: any = {
      properties: {
        "fair:preview": {
          center: [10.5, 45.2],
          zoom: { recommended: 18 },
          imagery: { url: "https://tiles.example.com/{z}/{x}/{y}" },
        },
      },
    };

    const { result, unmount } = renderHook(() =>
      useTryFairImagery({
        selectedModel: mockModel,
        mode: ModelType.DEMO,
        imageryUrl: null,
        imageryTileServiceType: null,
        oamItemId: null,
      }),
    );

    expect(result.current.imageryCenter).toEqual([10.5, 45.2]);
    unmount();
  });

  it("centers on custom imagery bounds without treating them as its coverage", () => {
    useStartMappingStore.setState({
      currentModelType: ModelType.IMAGERY,
      selectedImagery: {
        source: ImagerySource.CUSTOM,
        tileUrl: "https://tiles.example.com/{z}/{x}/{y}.png",
        tileServiceType: TileServiceType.XYZ,
        bounds: [10, 20, 30, 40],
      },
    });

    const { result, unmount } = renderHook(() =>
      useTryFairImagery({
        selectedModel: null,
        mode: ModelType.IMAGERY,
        imageryUrl: null,
        imageryTileServiceType: TileServiceType.XYZ,
        oamItemId: null,
      }),
    );

    expect(result.current.imageryCenter).toEqual([20, 30]); // (10+30)/2, (20+40)/2
    // Custom bounds are the chosen view, not the imagery's coverage.
    expect(result.current.imageryBounds).toBeNull();
    unmount();
  });

  it("keeps the applied custom imagery's bounds once the URL carries it, and drops them for another URL", () => {
    const tileUrl = "https://tiles.example.com/{z}/{x}/{y}.png";
    useStartMappingStore.setState({
      currentModelType: ModelType.IMAGERY,
      selectedImagery: {
        source: ImagerySource.CUSTOM,
        tileUrl,
        tileServiceType: TileServiceType.XYZ,
        bounds: [10, 20, 30, 40],
      },
    });
    const { result, rerender, unmount } = renderHook(
      ({ imageryUrl }) =>
        useTryFairImagery({
          selectedModel: null,
          mode: ModelType.IMAGERY,
          imageryUrl,
          imageryTileServiceType: TileServiceType.XYZ,
          oamItemId: null,
        }),
      { initialProps: { imageryUrl: tileUrl } },
    );
    expect(result.current.imageryCenter).toEqual([20, 30]);

    rerender({ imageryUrl: "https://other.example.com/{z}/{x}/{y}.png" });
    expect(useStartMappingStore.getState().selectedImagery?.bounds).toBeNull();
    unmount();
  });

  it("should return undefined imageryCenter when isCustomTMSImagery is true", () => {
    useStartMappingStore.setState({
      currentModelType: ModelType.IMAGERY,
      selectedImagery: {
        source: ImagerySource.CUSTOM,
        tileUrl: "https://tms.example.com/{z}/{x}/{-y}.png",
        tileServiceType: TileServiceType.TMS,
        bounds: null,
      },
    });

    const { result, unmount } = renderHook(() =>
      useTryFairImagery({
        selectedModel: null,
        mode: ModelType.IMAGERY,
        imageryUrl: "https://tms.example.com/{z}/{x}/{-y}.png",
        imageryTileServiceType: TileServiceType.TMS,
        oamItemId: null,
      }),
    );

    // TMS has no reliable extent, so the grid/camera stays put — the hook
    // reports no center to fit to.
    expect(result.current.imageryCenter).toBeUndefined();
    unmount();
  });

  it("should expose OAM bounds and an XYZ prediction URL (not the tilejson URL)", () => {
    const mockOamItem: any = {
      id: "oam-item-1",
      bbox: [-10, 5, 20, 15],
      geometry: { type: "Polygon", coordinates: [] },
      title: "OAM Image",
      provider: "HOT",
      gsd: 0.5,
      acquiredAt: "2024-01-01",
      license: "CC-BY",
      platform: "drone",
      thumbnailUrl: null,
      assetName: "visual",
      collection: "openaerialmap",
    };

    useStartMappingStore.setState({
      currentModelType: ModelType.IMAGERY,
      selectedImagery: {
        source: ImagerySource.OPEN_AERIAL_MAP,
        item: mockOamItem,
        tileUrl: "https://oam.example.com/tiles/{z}/{x}/{y}.png",
        bounds: [-10, 5, 20, 15],
      },
    });

    const { result, unmount } = renderHook(() =>
      useTryFairImagery({
        selectedModel: null,
        mode: ModelType.IMAGERY,
        imageryUrl: null,
        imageryTileServiceType: null,
        oamItemId: "oam-item-1",
      }),
    );

    expect(result.current.imageryBounds).toEqual([-10, 5, 20, 15]);
    // The backend must receive the raster XYZ template, never the tilejson URL.
    expect(result.current.predictionImageUri).toContain(
      "/items/oam-item-1/tiles/WebMercatorQuad/{z}/{x}/{y}",
    );
    expect(result.current.predictionImageUri).toContain("assets=visual");
    expect(result.current.predictionImageUri).not.toContain("tilejson");
    // 3-band RGB for the model; an alpha band (from nodata=0) breaks it.
    expect(result.current.predictionImageUri).toContain("format=jpeg");
    expect(result.current.predictionImageUri).not.toContain("nodata");
    unmount();
  });

  describe("with no imagery chosen", () => {
    const shownUrl = () => vi.mocked(useTileservice).mock.lastCall?.[1];
    const render = (
      options: Partial<Parameters<typeof useTryFairImagery>[0]>,
    ) =>
      renderHook(() =>
        useTryFairImagery({
          selectedModel: null,
          mode: ModelType.DEMO,
          imageryUrl: null,
          imageryTileServiceType: null,
          oamItemId: null,
          ...options,
        }),
      );

    it("shows no imagery when no model is chosen", () => {
      const { result } = render({});
      expect(shownUrl()).toBe("");
      expect(result.current.hasImagery).toBe(false);
    });

    it("shows no imagery for a model without a preview", () => {
      const model = { properties: {} } as BaseModelStacItem;
      const { result } = render({ selectedModel: model });
      expect(shownUrl()).toBe("");
      expect(result.current.hasImagery).toBe(false);
    });

    it("shows no imagery for an invalid custom URL", () => {
      useStartMappingStore.setState({ currentModelType: ModelType.IMAGERY });
      const { result } = render({
        mode: ModelType.IMAGERY,
        imageryUrl: "not a tile url",
      });
      expect(shownUrl()).toBe("");
      expect(result.current.hasImagery).toBe(false);
    });

    it("shows a sample's own imagery", () => {
      const url = "https://tiles.example.com/{z}/{x}/{y}.png";
      const model = {
        properties: { "fair:preview": { imagery: { url } } },
      } as unknown as BaseModelStacItem;
      const { result } = render({ selectedModel: model });
      expect(shownUrl()).toBe(url);
      expect(result.current.hasImagery).toBe(true);
    });

    it("counts a shared image that is still loading as chosen", () => {
      useStartMappingStore.setState({ currentModelType: ModelType.IMAGERY });
      const { result } = render({
        mode: ModelType.IMAGERY,
        oamItemId: "vantor-opendata/B030001100EF5210",
      });
      expect(shownUrl()).toBe("");
      expect(result.current.hasImagery).toBe(true);
    });

    it("gives up on a shared image that fails to load", () => {
      useStartMappingStore.setState({ currentModelType: ModelType.IMAGERY });
      vi.mocked(useOAMItem).mockReturnValue({
        item: null,
        loading: false,
        error: true,
      });
      const { result } = render({
        mode: ModelType.IMAGERY,
        oamItemId: "vantor-opendata/B030001100EF5210",
      });
      expect(result.current.hasImagery).toBe(false);
      vi.mocked(useOAMItem).mockReturnValue({
        item: null,
        loading: false,
        error: false,
      });
    });
  });
});

import { renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ImagerySource, TileServiceType } from "@/enums";
import { getImageryItem } from "@/features/try-fair/api/hot-imagery";
import {
  imageryItemKeyFromUrl,
  readModelInputs,
  useAppliedImagerySelections,
  useModelInputMemory,
} from "@/features/try-fair/hooks/use-model-input-memory";
import type { OAMImageryItem } from "@/features/try-fair/api/hot-imagery";

vi.mock("@/features/try-fair/api/hot-imagery", async (importOriginal) => ({
  ...(await importOriginal<
    typeof import("@/features/try-fair/api/hot-imagery")
  >()),
  getImageryItem: vi.fn(),
}));

const STORAGE_KEY = "__fAIr_try_fair_model_inputs_for_model_damage";

const item = (id: string, collection: string): OAMImageryItem => ({
  id,
  collection,
  bbox: [1, 2, 3, 4],
  geometry: { type: "Polygon", coordinates: [] },
  title: `${collection} ${id}`,
  provider: "Vantor",
  gsd: 0.5,
  acquiredAt: "2026-09-08",
  thumbnailUrl: null,
  assetName: "visual",
  license: "CC-BY-NC",
  platform: "satellite",
});

type MemoryProps = Parameters<typeof useModelInputMemory>[0];

const memory = (overrides: Partial<MemoryProps> = {}) => {
  const props: MemoryProps = {
    modelId: "damage",
    mainImagery: "vantor-opendata/B030",
    imageryNames: ["pre"],
    geoJSONKeys: ["buildings_geojson_uri"],
    inputImagery: {},
    inputSources: {},
    setInputImagery: vi.fn(),
    setInputSource: vi.fn(),
    ...overrides,
  };
  return { props, hook: renderHook(() => useModelInputMemory(props)) };
};

describe("useModelInputMemory", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
  });

  it("saves each applied input under the model, and forgets defaults and imagery", () => {
    const { hook } = memory();
    hook.result.current.rememberImagery(
      "pre",
      {
        source: ImagerySource.OPEN_AERIAL_MAP,
        item: item("B160", "vantor-opendata"),
        tileUrl: "https://example.org/tilejson.json",
        bounds: [1, 2, 3, 4],
      },
      "vantor-opendata/B030",
    );
    hook.result.current.rememberSource("buildings_geojson_uri", {
      source: "postpass",
      tags: { building: ["*"] },
    });
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "")).toEqual({
      pre: {
        main: "vantor-opendata/B030",
        source: ImagerySource.OPEN_AERIAL_MAP,
        item: "vantor-opendata/B160",
      },
      buildings_geojson_uri: { source: "postpass", tags: { building: ["*"] } },
    });

    hook.result.current.rememberSource("buildings_geojson_uri", {
      source: "raw-data",
    });
    hook.result.current.forgetImagery();
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "")).toEqual({});
  });

  it("remembers an input against main imagery applied with it, before the URL shows it", () => {
    const { hook } = memory({ mainImagery: "vantor-opendata/B030" });
    hook.result.current.rememberImagery(
      "pre",
      {
        source: ImagerySource.OPEN_AERIAL_MAP,
        item: item("B160", "vantor-opendata"),
        tileUrl: "https://example.org/tilejson.json",
        bounds: [1, 2, 3, 4],
      },
      "vantor-opendata/NEW1",
    );

    expect(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "").pre.main).toBe(
      "vantor-opendata/NEW1",
    );
  });

  it("restores remembered inputs the URL leaves out", async () => {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        pre: {
          main: "vantor-opendata/B030",
          source: ImagerySource.OPEN_AERIAL_MAP,
          item: "6a92",
        },
        buildings_geojson_uri: {
          source: "link",
          url: "https://example.org/b.geojson",
        },
      }),
    );
    vi.mocked(getImageryItem).mockResolvedValue(item("6a92", "openaerialmap"));
    const { props } = memory();

    expect(props.setInputSource).toHaveBeenCalledWith("buildings_geojson_uri", {
      source: "link",
      url: "https://example.org/b.geojson",
    });
    await waitFor(() =>
      expect(props.setInputImagery).toHaveBeenCalledWith(
        "pre",
        expect.stringContaining(
          "/collections/openaerialmap/items/6a92/tiles/WebMercatorQuad/",
        ),
      ),
    );
    expect(getImageryItem).toHaveBeenCalledWith("6a92", expect.anything());
  });

  it("restores imagery only onto the main imagery it was picked with", async () => {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        pre: {
          main: "openaerialmap/other",
          source: ImagerySource.CUSTOM,
          url: "https://example.org/{z}/{x}/{y}.png",
          tileServiceType: TileServiceType.XYZ,
        },
      }),
    );
    const { props } = memory();

    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(props.setInputImagery).not.toHaveBeenCalled();
  });

  it("keeps an input the user applies while the remembered one loads", async () => {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        pre: {
          main: "vantor-opendata/B030",
          source: ImagerySource.OPEN_AERIAL_MAP,
          item: "6a92",
        },
      }),
    );
    let resolveItem: (value: OAMImageryItem) => void = () => undefined;
    vi.mocked(getImageryItem).mockReturnValue(
      new Promise((resolve) => {
        resolveItem = resolve;
      }),
    );
    const { props, hook } = memory();
    props.inputImagery = { pre: "https://picked.example.org/{z}/{x}/{y}.png" };
    hook.rerender();
    resolveItem(item("6a92", "openaerialmap"));

    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(props.setInputImagery).not.toHaveBeenCalled();
  });

  it("keeps what the URL sets over what is remembered, key by key", async () => {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        pre: {
          main: "vantor-opendata/B030",
          source: ImagerySource.CUSTOM,
          url: "https://example.org/{z}/{x}/{y}.png",
          tileServiceType: TileServiceType.XYZ,
        },
        buildings_geojson_uri: { source: "postpass" },
      }),
    );
    const { props } = memory({
      inputImagery: { pre: "https://shared.example.org/{z}/{x}/{y}.png" },
      inputSources: { buildings_geojson_uri: { source: "raw-data" } },
    });

    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(props.setInputImagery).not.toHaveBeenCalled();
    expect(props.setInputSource).not.toHaveBeenCalled();

    const sharedImageryOnly = memory({
      inputImagery: { pre: "https://shared.example.org/{z}/{x}/{y}.png" },
    });
    expect(sharedImageryOnly.props.setInputSource).toHaveBeenCalledWith(
      "buildings_geojson_uri",
      { source: "postpass" },
    );
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(sharedImageryOnly.props.setInputImagery).not.toHaveBeenCalled();
  });

  it("ignores keys the model no longer declares and values a shared link would reject", () => {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        pre: {
          main: "m",
          source: ImagerySource.CUSTOM,
          url: "https://x/{z}/{x}/{y}",
          tileServiceType: "bogus",
        },
        post: {
          main: "m",
          source: ImagerySource.OPEN_AERIAL_MAP,
          item: "dem/x",
        },
        buildings_geojson_uri: {
          source: "link",
          url: "http://insecure.example.org/b.geojson",
        },
        roads_geojson_uri: { source: "postpass" },
        footprints_geojson_uri: { source: "postpass" },
      }),
    );
    expect(
      readModelInputs(
        "damage",
        ["pre", "post"],
        ["buildings_geojson_uri", "footprints_geojson_uri"],
      ),
    ).toEqual({
      imagery: {},
      sources: { footprints_geojson_uri: { source: "postpass" } },
    });

    localStorage.setItem(STORAGE_KEY, "{not json");
    expect(
      readModelInputs("damage", ["pre"], ["buildings_geojson_uri"]),
    ).toEqual({ imagery: {}, sources: {} });
  });
});

describe("useAppliedImagerySelections", () => {
  beforeEach(() => vi.clearAllMocks());

  it("reads a Vantor item on the After tab and an OpenAerialMap item on the Before tab", async () => {
    const vantor = item("B030", "vantor-opendata");
    const oam = item("6a92", "openaerialmap");
    vi.mocked(getImageryItem).mockImplementation(async (key) =>
      key === "vantor-opendata/B030" ? vantor : oam,
    );
    const { result } = renderHook(() =>
      useAppliedImagerySelections({
        post: "https://tiles.example.org/raster/collections/vantor-opendata/items/B030/tiles/WebMercatorQuad/{z}/{x}/{y}?assets=visual",
        pre: "https://api.example.org/raster/collections/openaerialmap/tiles/WebMercatorQuad/{z}/{x}/{y}?assets=visual&ids=6a92",
      }),
    );

    expect(result.current).toEqual({ post: null, pre: null });
    await waitFor(() =>
      expect(result.current.post).toMatchObject({
        source: ImagerySource.OPEN_AERIAL_MAP,
        item: vantor,
      }),
    );
    await waitFor(() =>
      expect(result.current.pre).toMatchObject({
        source: ImagerySource.OPEN_AERIAL_MAP,
        item: oam,
      }),
    );
  });

  it("reads other URLs, and items that can't be fetched, as custom imagery", async () => {
    vi.mocked(getImageryItem).mockRejectedValue(new Error("404"));
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const url =
      "https://api.example.org/raster/collections/openaerialmap/items/gone/tiles/{z}/{x}/{y}";
    const { result } = renderHook(() =>
      useAppliedImagerySelections({
        pre: "https://tiles.example.org/{z}/{x}/{y}.png",
        post: url,
      }),
    );
    expect(result.current.pre).toMatchObject({
      source: ImagerySource.CUSTOM,
      tileUrl: "https://tiles.example.org/{z}/{x}/{y}.png",
    });
    await waitFor(() =>
      expect(result.current.post).toMatchObject({
        source: ImagerySource.CUSTOM,
        tileUrl: url,
      }),
    );
  });

  it("only reads catalog collections as items", () => {
    expect(
      imageryItemKeyFromUrl(
        "https://x.org/collections/dem/items/abc/tiles/{z}/{x}/{y}",
      ),
    ).toBeNull();
    expect(
      imageryItemKeyFromUrl(
        "https://x.org/collections/maxar-opendata/items/abc/tiles/{z}/{x}/{y}",
      ),
    ).toBe("maxar-opendata/abc");
    expect(
      imageryItemKeyFromUrl(
        "https://x.org/collections/openaerialmap/items/%E0%A4%A/tiles/{z}/{x}/{y}",
      ),
    ).toBeNull();
  });
});

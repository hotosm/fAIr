import { describe, expect, it } from "vitest";
import { TryFairMapOutputType } from "@/enums";
import { mapAgainLink } from "@/features/user-profile/components/map-requests/map-again";
import type { TOfflinePrediction } from "@/types";

const OAM =
  "https://api.imagery.hotosm.org/raster/collections/openaerialmap/items/abc-123/tiles/{z}/{x}/{y}";

const prediction = (
  overrides: Partial<TOfflinePrediction> = {},
): TOfflinePrediction =>
  ({
    local_model_stac_id: "damage-local-7",
    category: "building-damage",
    image_uri: OAM,
    imagery: { post: OAM, pre: "https://tiles.example.com/pre/{z}/{x}/{y}" },
    zoom: 19,
    params: {
      confidence_threshold: 0.4,
      tile_overlap: 32,
      buildings_geojson_uri: "https://example.com/buildings.geojson",
    },
    ...overrides,
  }) as TOfflinePrediction;

const searchOf = (link: string) =>
  new URL(link, "https://fair.test").searchParams;

describe("mapAgainLink", () => {
  it("opens Start Mapping with this request's model, imagery, zoom and settings, centred on its area", () => {
    const link = mapAgainLink(
      prediction(),
      [10, 20, 12, 24],
      TryFairMapOutputType.POINTS,
    );
    expect(link.startsWith("/try-fair?")).toBe(true);
    const search = searchOf(link);
    expect(search.get("model")).toBe("damage-local-7");
    expect(search.get("feature")).toBe("building-damage");
    expect(search.get("mode")).toBe("imagery");
    expect(search.get("mappingMode")).toBe("advanced");
    expect(search.get("output")).toBe("points");
    expect(search.get("resolution")).toBe("mid");
    expect(search.get("confidence")).toBe("0.4");
    expect(search.get("imagery")).toBe(OAM);
    expect(search.get("oamItem")).toBe("abc-123");
    expect(JSON.parse(search.get("inputImagery")!)).toEqual({
      post: OAM,
      pre: "https://tiles.example.com/pre/{z}/{x}/{y}",
    });
    expect(search.get("area")).toBe("11.000000,22.000000");
  });

  it("keeps a Vantor scene as its catalog item", () => {
    const vantor =
      "https://api.imagery.hotosm.org/raster/collections/vantor-opendata/items/105001/tiles/{z}/{x}/{y}";
    const search = searchOf(
      mapAgainLink(
        prediction({ image_uri: vantor }),
        null,
        TryFairMapOutputType.POLYGON,
      ),
    );
    expect(search.get("oamItem")).toBe("vantor-opendata/105001");
    // Start Mapping loads a catalog item from its TileJSON, so the request's own tile type would mark it invalid.
    expect(search.has("imageryType")).toBe(false);
  });

  it("leaves GeoJSON inputs to Start Mapping's own source, keeping the other settings", () => {
    const search = searchOf(
      mapAgainLink(prediction(), null, TryFairMapOutputType.POLYGON),
    );
    expect(JSON.parse(search.get("params")!)).toEqual({ tile_overlap: 32 });
    expect(search.has("area")).toBe(false);
  });

  it("keeps a zoom without a preset as its number", () => {
    const search = searchOf(
      mapAgainLink(
        prediction({ zoom: 21 }),
        null,
        TryFairMapOutputType.POLYGON,
      ),
    );
    expect(search.get("resolution")).toBe("21");
  });
});

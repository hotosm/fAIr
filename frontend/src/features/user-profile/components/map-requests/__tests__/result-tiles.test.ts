import { describe, expect, it } from "vitest";
import {
  LARGE_RESULT_FEATURES,
  largeResultTilesUrl,
} from "@/features/user-profile/components/map-requests/result-tiles";

const assets = {
  geojson: "https://example.org/predictions.geojson",
  geoparquet: "https://example.org/predictions.parquet",
  pmtiles: "https://example.org/predictions.pmtiles",
};

describe("largeResultTilesUrl", () => {
  it("draws a result over the limit from its PMTiles", () => {
    expect(
      largeResultTilesUrl({ feature_count: LARGE_RESULT_FEATURES + 1, assets }),
    ).toBe(assets.pmtiles);
  });

  it("keeps a result at or under the limit on its GeoJSON", () => {
    expect(
      largeResultTilesUrl({ feature_count: LARGE_RESULT_FEATURES, assets }),
    ).toBeUndefined();
    expect(
      largeResultTilesUrl({ feature_count: null, assets }),
    ).toBeUndefined();
  });

  it("keeps a large result without PMTiles on its GeoJSON", () => {
    expect(
      largeResultTilesUrl({
        feature_count: LARGE_RESULT_FEATURES + 1,
        assets: { geojson: assets.geojson, geoparquet: assets.geoparquet },
      }),
    ).toBeUndefined();
  });
});

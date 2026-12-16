import { describe, expect, it } from "vitest";
import { ModelType, TileServiceType, TryFairResolution } from "@/enums";
import type { BaseModelStacItem } from "@/features/try-fair/api/stac";
import {
  imageryKeptOnModelSwitch,
  keptGridCenter,
  resolutionKeptOnModelSwitch,
} from "@/features/try-fair/utils/common";

const oamItemSample =
  "https://tiles.imagery.hotosm.org/raster/collections/openaerialmap/items/2cb40d6b-cc76-411e-9496-9cabf1402bea/tiles/WebMercatorQuad/{z}/{x}/{y}?assets=visual";
const tileSample =
  "https://tiles.openaerialmap.org/690585b76415e43597ffd7ea/0/690585b76415e43597ffd7eb/{z}/{x}/{y}";

describe("imageryKeptOnModelSwitch", () => {
  it("keeps OAM sample imagery as that OAM item", () => {
    expect(imageryKeptOnModelSwitch(ModelType.DEMO, oamItemSample)).toEqual({
      url: null,
      tileServiceType: null,
      oamItemId: "2cb40d6b-cc76-411e-9496-9cabf1402bea",
    });
  });

  it("keeps any other sample imagery as its tile URL", () => {
    expect(imageryKeptOnModelSwitch(ModelType.DEMO, tileSample)).toEqual({
      url: tileSample,
      tileServiceType: TileServiceType.XYZ,
      oamItemId: null,
    });
  });

  it("leaves the user's own imagery to the existing selection", () => {
    expect(
      imageryKeptOnModelSwitch(ModelType.IMAGERY, oamItemSample),
    ).toBeUndefined();
  });

  it("keeps nothing when there is no sample imagery", () => {
    expect(imageryKeptOnModelSwitch(ModelType.DEMO, undefined)).toBeUndefined();
  });
});

describe("resolutionKeptOnModelSwitch", () => {
  const modelWithZoom = (min: number, max: number) =>
    ({
      properties: { "fair:preview": { zoom: { recommended: min, min, max } } },
    }) as unknown as BaseModelStacItem;

  it("keeps a zoom the next model accepts", () => {
    expect(
      resolutionKeptOnModelSwitch(TryFairResolution.MID, modelWithZoom(18, 21)),
    ).toBe(TryFairResolution.MID);
  });

  it("clamps a zoom above the next model's range to its maximum", () => {
    expect(resolutionKeptOnModelSwitch(21, modelWithZoom(18, 19))).toBe(
      TryFairResolution.MID,
    );
  });

  it("clamps a zoom below the next model's range to its minimum", () => {
    expect(
      resolutionKeptOnModelSwitch(TryFairResolution.LOW, modelWithZoom(20, 22)),
    ).toBe(TryFairResolution.HIGH);
  });
});

describe("keptGridCenter", () => {
  const center: [number, number] = [-13.2372, 8.4753];

  it("keeps the centre while the same imagery is shown", () => {
    expect(keptGridCenter({ imageryKey: "oam-1", center }, "oam-1")).toEqual(
      center,
    );
  });

  it("drops the centre once the imagery changes", () => {
    expect(
      keptGridCenter({ imageryKey: "oam-1", center }, "oam-2"),
    ).toBeUndefined();
  });

  it("keeps a link's centre before its sample model is known", () => {
    expect(keptGridCenter({ imageryKey: null, center }, null)).toEqual(center);
    expect(keptGridCenter({ imageryKey: null, center }, "sample")).toEqual(
      center,
    );
  });

  it("keeps nothing without a kept view", () => {
    expect(keptGridCenter(null, "oam-1")).toBeUndefined();
  });
});

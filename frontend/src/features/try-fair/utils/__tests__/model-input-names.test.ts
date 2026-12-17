import { describe, expect, it } from "vitest";
import type { BaseModelStacItem } from "@/features/try-fair/api/stac";
import {
  imageryInputLabel,
  imagerySourceName,
  modelInputSubtext,
  shortImageryTitle,
  imageryInputShortName,
} from "@/features/try-fair/utils/model-input-names";
import { getGeoJSONInputs } from "@/features/try-fair/utils/model-inputs";

const model = (
  keywords: string[],
  inputs: { name: string; description?: string; "fair:optional"?: boolean }[],
  geoJSONParams: { key: string; "fair:osm_tags"?: Record<string, string[]> }[],
  classTags: Record<string, string[]>[] = [],
) =>
  ({
    properties: {
      title: "Model",
      keywords,
      "mlm:input": inputs,
      "mlm:hyperparameters": Object.fromEntries(
        geoJSONParams.map(({ key }) => [`inference.${key}`, ""]),
      ),
      "fair:hyperparameters_spec": geoJSONParams.map((param) => ({
        type: "str",
        default: "",
        ...param,
      })),
      "mlm:output": [
        {
          name: "classes",
          "classification:classes": classTags.map((tags, value) => ({
            value,
            name: `class-${value}`,
            "fair:osm_tags": tags,
          })),
        },
      ],
    },
  }) as unknown as BaseModelStacItem;

const damage = model(
  ["building", "semantic-segmentation", "polygon"],
  [
    { name: "post", description: "Imagery after the event" },
    {
      name: "pre",
      description: "Imagery before the event",
      "fair:optional": true,
    },
  ],
  [{ key: "buildings_geojson_uri" }],
  [{ building: ["*"] }, { "destroyed:building": ["*"] }],
);
const road = model(
  ["road", "classification", "line"],
  [{ name: "image" }],
  [
    {
      key: "roads_geojson_uri",
      "fair:osm_tags": { highway: ["primary", "residential"] },
    },
  ],
);
const buildingsOnly = model(
  ["building", "instance-segmentation", "polygon"],
  [{ name: "image" }],
  [],
);
const unknown = model(
  ["semantic-segmentation", "polygon"],
  [{ name: "image" }],
  [{ key: "flood_extent_geojson_uri" }],
  [{ water: ["flood"] }],
);

const imageryLabels = (item: BaseModelStacItem) =>
  item.properties["mlm:input"].map((input) =>
    imageryInputLabel(input, item.properties["mlm:input"].length),
  );

describe("model input names", () => {
  it("names the damage model's inputs from its STAC item", () => {
    const [buildings] = getGeoJSONInputs(damage);
    expect(imageryLabels(damage)).toEqual([
      "Imagery after the event",
      "Imagery before the event",
    ]);
    expect(buildings).toMatchObject({
      label: "Building footprints",
      noun: "footprints",
      items: "footprints",
    });
    expect(
      modelInputSubtext({
        imagerySource: "OpenAerialMap",
        otherImagery: [imageryLabels(damage)[1]],
        geoJSON: [{ names: buildings, source: { source: "raw-data" } }],
      }),
    ).toBe("+ before imagery, OpenStreetMap footprints");
  });

  it("names the road model's roads input and its sources", () => {
    const [roads] = getGeoJSONInputs(road);
    expect(imageryLabels(road)).toEqual(["Imagery"]);
    expect(roads).toMatchObject({
      label: "Roads",
      noun: "roads",
      items: "roads",
    });
    const subtext = (
      source: Parameters<typeof modelInputSubtext>[0]["geoJSON"][0]["source"],
    ) =>
      modelInputSubtext({
        imagerySource: "OpenAerialMap",
        otherImagery: [],
        geoJSON: [{ names: roads, source }],
      });
    expect(subtext({ source: "postpass" })).toBe(
      "+ OpenStreetMap roads (Postpass)",
    );
    expect(subtext({ source: "file" })).toBe("+ roads from a file");
    expect(subtext({ source: "link" })).toBe("+ roads from a link");
    expect(subtext({ source: "map-request", id: 12 })).toBe(
      "+ roads from map request #12",
    );
  });

  it("shows only the imagery source for an imagery-only model", () => {
    expect(getGeoJSONInputs(buildingsOnly)).toEqual([]);
    expect(imageryLabels(buildingsOnly)).toEqual(["Imagery"]);
    expect(
      modelInputSubtext({
        imagerySource: "OpenAerialMap",
        otherImagery: [],
        geoJSON: [],
      }),
    ).toBe("OpenAerialMap");
  });

  it("reads an unknown parameter's key and input name", () => {
    const [flood] = getGeoJSONInputs(unknown);
    expect(flood).toMatchObject({
      label: "Flood extent",
      noun: "flood extent",
      items: "features",
    });
    expect(
      imageryInputLabel(
        {
          name: "sar_vv",
          description:
            "Sentinel-1 VV backscatter in decibels, resampled to 10 m and normalised to the training range",
        },
        2,
      ),
    ).toBe("Sar vv imagery");
    expect(imageryInputShortName("SAR backscatter")).toBe("SAR backscatter");
    expect(imageryInputShortName("Imagery before the event")).toBe(
      "before imagery",
    );
  });

  it("shortens imagery titles and reads their source", () => {
    const title = "Vantor WorldView-2, 8 September 2026 (OpenAerialMap)";
    expect(shortImageryTitle(title)).toBe("Vantor WorldView-2");
    expect(imagerySourceName(title)).toBe("OpenAerialMap");
    expect(shortImageryTitle("Banepa")).toBe("Banepa");
    expect(imagerySourceName("Banepa")).toBeNull();
  });
});

import { describe, expect, it } from "vitest";
import {
  getInferenceParams,
  type BaseModelStacItem,
} from "@/features/try-fair/api/stac";
import {
  countFeaturesByTag,
  getGeoJSONInputs,
  osmTagsFromRows,
  osmTagsLabel,
} from "@/features/try-fair/utils/model-inputs";

const damageModel = {
  properties: {
    keywords: ["building", "semantic-segmentation", "polygon"],
    "mlm:hyperparameters": {
      "inference.confidence_threshold": 0.5,
      "inference.buildings_geojson_uri": "",
      "inference.tile_format": "png",
    },
    "fair:hyperparameters_spec": [
      { key: "confidence_threshold", type: "float", default: 0.5 },
      {
        key: "buildings_geojson_uri",
        type: "str",
        default: "",
        description: "Building footprints to grade.",
      },
      { key: "tile_format", type: "str", default: "png", values: ["png"] },
    ],
    "mlm:output": [
      {
        name: "damage",
        "classification:classes": [
          { value: 0, name: "background", nodata: true },
          { value: 1, name: "no-damage", "fair:osm_tags": { building: ["*"] } },
          {
            value: 2,
            name: "destroyed",
            "fair:osm_tags": { "destroyed:building": ["*"] },
          },
        ],
      },
    ],
  },
} as unknown as BaseModelStacItem;

describe("getGeoJSONInputs", () => {
  it("finds *_geojson_uri str params and takes OSM tags from the model's classes", () => {
    expect(getGeoJSONInputs(damageModel)).toEqual([
      {
        key: "buildings_geojson_uri",
        label: "Building footprints",
        noun: "footprints",
        items: "footprints",
        osmTags: { building: ["*"], "destroyed:building": ["*"] },
        geometryType: "polygon",
      },
    ]);
  });

  it("prefers the param's own fair:osm_tags and the model's line keyword", () => {
    const roadModel = {
      properties: {
        keywords: ["road", "classification", "line"],
        "mlm:hyperparameters": { "inference.roads_geojson_uri": "" },
        "fair:hyperparameters_spec": [
          {
            key: "roads_geojson_uri",
            type: "str",
            default: "",
            "fair:osm_tags": { highway: ["primary", "residential"] },
          },
        ],
        "mlm:output": [
          {
            name: "surface",
            "classification:classes": [
              {
                value: 0,
                name: "paved",
                "fair:osm_tags": { surface: ["asphalt"] },
              },
            ],
          },
        ],
      },
    } as unknown as BaseModelStacItem;

    const [roads] = getGeoJSONInputs(roadModel);
    expect(roads.osmTags).toEqual({ highway: ["primary", "residential"] });
    expect(roads.geometryType).toBe("line");
    expect(osmTagsLabel(roads.osmTags)).toBe("highway=primary|residential");
  });

  it("keeps GeoJSON inputs out of the parameters shown with Advanced Settings", () => {
    expect(getInferenceParams(damageModel).map(({ key }) => key)).toEqual([
      "confidence_threshold",
      "tile_format",
    ]);
  });
});

describe("OpenStreetMap tag rows", () => {
  it("reads typed tags, defaulting to any value", () => {
    expect(
      osmTagsFromRows([
        "building=*",
        "ruins:building",
        "highway=primary|track",
        "=x",
      ]),
    ).toEqual({
      building: ["*"],
      "ruins:building": ["*"],
      highway: ["primary", "track"],
    });
  });

  it("counts fetched features by tag, from nested or flat tags", () => {
    const feature = (properties: Record<string, unknown>): GeoJSON.Feature => ({
      type: "Feature",
      geometry: { type: "Point", coordinates: [0, 0] },
      properties,
    });
    expect(
      countFeaturesByTag(
        {
          type: "FeatureCollection",
          features: [
            feature({ tags: { building: "yes" } }),
            feature({ tags: { "destroyed:building": "yes" } }),
            feature({ building: "house" }),
            feature({ tags: { highway: "track" } }),
          ],
        },
        { building: ["*"], "destroyed:building": ["*"], highway: ["primary"] },
      ),
    ).toEqual({ building: 2, "destroyed:building": 1, highway: 0 });
  });
});

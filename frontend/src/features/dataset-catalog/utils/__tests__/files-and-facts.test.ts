import { taskName } from "@/components/shared/task-label";
import { describe, expect, it } from "vitest";
import type {
  DatasetRow,
  PredictionRow,
} from "@/features/dataset-catalog/types";
import {
  datasetEntry,
  labelsGeojsonUrl,
  predictionEntry,
  shapeName,
} from "@/features/dataset-catalog/utils/entries";
import {
  citation,
  datasetFiles,
  formatFileSize,
  imageryDescription,
  modelAccuracy,
  predictionFiles,
  parameterLabel,
  settingFacts,
  trainingFacts,
  validationAnswer,
} from "@/features/dataset-catalog/utils/files-and-facts";
import { datasetSnippet } from "@/features/dataset-catalog/utils/snippets";
import type { OAMImageryItem } from "@/features/try-fair/api/hot-imagery";
import type { BaseModelStacItem } from "@/features/try-fair/api/stac";

const FILES = "https://api.example/artifacts/trees";

const dataset = (
  assets: string[],
  overrides: Partial<DatasetRow> = {},
): DatasetRow => ({
  id: 7,
  stac_id: "trees-1a2b3c",
  title: "Trees",
  imagery: {
    image: "https://tiles.openaerialmap.org/a/0/b/{z}/{x}/{y}",
  },
  category: "trees",
  visibility: "public",
  user: { osm_id: 1, username: "mapper" },
  star_count: 0,
  is_starred: false,
  is_pinned: false,
  models_count: 0,
  created_at: "2026-11-28T10:00:00Z",
  assets: { labels: "https://s3/labels.geojson?signature" },
  stac: {
    geometry: { type: "Point", coordinates: [0, 0] },
    assets: Object.fromEntries(
      assets.map((key) => [
        key,
        {
          href: `${FILES}/${key}/${key}.bin`,
          ...(key === "labels_parquet" && { "table:row_count": 220 }),
        },
      ]),
    ),
    properties: {
      version: "1",
      gsd: 0.0741,
      keywords: ["tree", "point"],
      "label:tasks": ["object-detection"],
    },
  },
  ...overrides,
});

const prediction = {
  id: 16,
  stac_id: "prediction-16",
  description: "",
  category: "trees",
  visibility: "private",
  user: { osm_id: 1, username: "mapper" },
  star_count: 2,
  is_starred: true,
  is_pinned: false,
  submitted_at: "2026-12-18T18:04:11Z",
  feature_count: 0,
  geometry: null,
  image_uri: "https://tiles.example/{z}/{x}/{y}",
  local_model_stac_id: "trees-model",
  model_name: "trees-model",
  model_title: "Tree finder",
  zoom: 20,
  params: { min_area_m2: 2 },
  assets: {
    geojson: "https://s3/a.geojson",
    geoparquet: "https://s3/a.parquet",
  },
} as unknown as PredictionRow;

const titles = (files: { title: string }[]) => files.map(({ title }) => title);

describe("datasetFiles()", () => {
  const row = dataset([
    "download",
    "labels_parquet",
    "labels_pmtiles",
    "tiles_parquet",
    "imagery_pre",
    "imagery_post",
    "imagery_pmtiles_pre",
    "imagery_pmtiles_post",
  ]);

  it("keeps the ZIP and the GeoJSON labels in Basic", () => {
    expect(titles(datasetFiles(row, false))).toEqual([
      "All files (ZIP)",
      "Labels (GeoJSON)",
    ]);
  });

  it("names the imagery of every input in Advanced", () => {
    expect(titles(datasetFiles(row, true))).toEqual([
      "All files (ZIP)",
      "Labels (GeoJSON)",
      "Labels (GeoParquet)",
      "Tile index (GeoParquet)",
      "Imagery, pre (GeoTIFF)",
      "Imagery, post (GeoTIFF)",
      "Imagery, pre (PMTiles)",
      "Imagery, post (PMTiles)",
      "Labels for web maps (PMTiles)",
    ]);
  });
});

describe("labelsGeojsonUrl()", () => {
  it("uses the presigned link only for a private dataset", () => {
    expect(labelsGeojsonUrl(dataset([], { visibility: "private" }))).toBe(
      "https://s3/labels.geojson?signature",
    );
    expect(labelsGeojsonUrl(dataset([]))).toMatch(
      /datasets\/7\/labels\.geojson$/,
    );
  });
});

describe("trainingFacts()", () => {
  const facts = (row: DatasetRow) =>
    trainingFacts(row, datasetEntry(row)).map(({ label, value, note }) =>
      [label, value, note].filter(Boolean).join(" "),
    );

  it("states the place, tiles, their size, resolution, labels and classes", () => {
    const row = dataset(["chips-image", "labels_parquet"]);
    row.stac.assets["chips-image"]["proj:shape"] = [512, 256];
    row.stac.properties["fair:location"] = {
      name: "Dodoma",
      country_code: "TZ",
    };
    row.stac.properties["fair:chip_count"] = 2639;
    row.stac.properties["label:classes"] = [
      { name: "roof", classes: ["metal", "tile"] },
    ];

    expect(facts(row)).toEqual([
      "Location Dodoma, Tanzania",
      "Tiles 2,639 256 × 512 px",
      "Resolution 7.4 cm/px",
      "Labels 220 in 2 classes",
    ]);
  });

  it.each([
    [{ name: "Singapore", country_code: "SG" }, "Location Singapore"],
    [{ country_code: "NP" }, "Location Nepal"],
  ])("names a place once and a country alone", (location, text) => {
    const row = dataset([]);
    row.stac.properties["fair:location"] = location;

    expect(facts(row)[0]).toBe(text);
  });

  it("leaves out what an older dataset doesn't record", () => {
    const row = dataset([]);
    row.stac.properties.gsd = undefined;

    expect(facts(row)).toEqual(["Labels Not recorded"]);
  });
});

it.each([
  [51_579_491, "52 MB"],
  [3_503_223, "3.5 MB"],
  [42_000, "42 KB"],
  [2_400_000_000, "2.4 GB"],
])("writes %i bytes as %s", (bytes, text) => {
  expect(formatFileSize(bytes)).toBe(text);
});

describe("validationAnswer()", () => {
  it("is validated only once every tile has enough answers", () => {
    expect(validationAnswer(null).value).toBe("Not validated");
    expect(
      validationAnswer({ tiles: 200, checked: 199, accepted: 100 }),
    ).toMatchObject({
      value: "In progress",
      note: "99% of 200 tiles checked",
    });
    expect(
      validationAnswer({ tiles: 200, checked: 200, accepted: 190 }),
    ).toEqual({ value: "Validated", note: "95% of 200 tiles correct" });
  });
});

describe("datasetSnippet()", () => {
  it("opens the GeoTIFF when the dataset has one", () => {
    const code = datasetSnippet(
      "https://stac/x",
      dataset(["imagery", "imagery_pmtiles"]).stac.assets,
    );
    expect(code).toContain(
      'imagery = rioxarray.open_rasterio(item.assets["imagery"].href)',
    );
    expect(code).not.toContain("imagery_pmtiles");
  });

  it("gives the TMS link when the dataset has only PMTiles", () => {
    const code = datasetSnippet(
      "https://stac/x",
      dataset(["imagery_pmtiles"]).stac.assets,
    );
    expect(code).toContain('item.get_links("source")');
    expect(code).not.toContain("rioxarray");
  });
});

describe("entries", () => {
  it("reads the count, shape and task of a dataset from its STAC item", () => {
    expect(datasetEntry(dataset(["labels_parquet"]))).toMatchObject({
      count: 220,
      shape: "Points",
      task: "Detection",
    });
  });

  it("draws labels only for a public dataset, whose files need no sign-in", () => {
    const assets = ["labels_pmtiles"];
    expect(datasetEntry(dataset(assets)).overlay?.layer).toBe("labels");
    expect(
      datasetEntry(dataset(assets, { visibility: "private" })).overlay,
    ).toBeUndefined();
  });

  it("uses the saved picture of a public dataset only", () => {
    const assets = ["thumbnail"];
    expect(datasetEntry(dataset(assets)).thumbnailUrl).toMatch(/thumbnail/);
    expect(
      datasetEntry(dataset(assets, { visibility: "private" })).thumbnailUrl,
    ).toBeUndefined();
  });

  it("names an undescribed prediction and draws nothing for an empty one", () => {
    expect(predictionEntry(prediction)).toMatchObject({
      title: "Map request",
      isPrivate: true,
      count: 0,
      overlay: undefined,
    });
  });

  it("moves hashtags out of the title and draws on the image after the event", () => {
    const entry = predictionEntry({
      ...prediction,
      description: "Trishuli damage #NepalFlood2026",
      imagery: { pre: "https://before", post: "https://after" },
    });
    expect(entry).toMatchObject({
      title: "Trishuli damage",
      hashtags: ["#nepalflood2026"],
      imageryUrl: "https://after",
      beforeImageryUrl: "https://before",
    });
    expect(citation(entry)).toBe(
      `mapper (2026). Trishuli damage. fAIr. ${window.location.origin}/datasets/predictions/16`,
    );
  });

  it("credits the producers of a dataset, or the account that added it", () => {
    const row = dataset([]);
    expect(datasetEntry(row).madeBy).toBe("mapper");
    row.stac.properties.providers = [
      { name: "UN Mappers", roles: ["producer"] },
      { name: "mapper", roles: ["processor"] },
    ];
    const entry = datasetEntry(row);
    expect(entry.madeBy).toBe("UN Mappers");
    expect(citation(entry, "1")).toBe(
      `UN Mappers (2026). Trees, version 1. fAIr. ${window.location.origin}/datasets/7`,
    );
  });

  it("ignores unknown shapes and tasks", () => {
    expect(shapeName(["tree", "point"])).toBe("Points");
    expect(shapeName(["tree"])).toBeUndefined();
    expect(taskName(["other"])).toBeUndefined();
  });
});

describe("predictions", () => {
  it("offers PMTiles only when the result has features", () => {
    expect(titles(predictionFiles(prediction, true))).toEqual([
      "Features (GeoJSON)",
      "Features (GeoParquet)",
    ]);
    expect(titles(predictionFiles(prediction, false))).toEqual([
      "Features (GeoJSON)",
    ]);
  });
});

it("keeps the Hugging Face link and no other alternate one", () => {
  const link = "https://huggingface.co/datasets/hotosm/trees";
  const linked = (href: string) => {
    const row = dataset([]);
    row.stac.links = [{ rel: "alternate", href }];
    return datasetEntry(row).huggingFaceUrl;
  };
  expect(linked(link)).toBe(link);
  expect(linked("https://example.org/trees")).toBeUndefined();
});

it("shows a long link setting as its host, with the link to copy", () => {
  const link = "https://postpass.geofabrik.de/api/interpreter?data=SELECT";
  expect(
    settingFacts({
      classes: "osm:building",
      buildings_uri: link,
      labels_uri: "",
    }),
  ).toEqual([
    { label: "Classes", value: "osm:building" },
    {
      label: "Buildings link",
      value: "postpass.geofabrik.de",
      copy: { text: link, what: "link" },
    },
  ]);
});

it.each([
  ["buildings_geojson_uri", "Buildings GeoJSON link"],
  ["labels_url", "Labels link"],
  ["confidence_threshold", "Confidence threshold"],
  ["_private", "Private"],
  ["use_constructor", "Use constructor"],
])("labels the parameter %s as %s", (key, label) => {
  expect(parameterLabel(key)).toBe(label);
});

it.each(["http://host:99999/x", "https://", "s3://bucket/key", 2])(
  "shows the setting %s as plain text",
  (value) => {
    expect(settingFacts({ setting: value })).toEqual([
      { label: "Setting", value: String(value) },
    ]);
  },
);

it.each([
  [
    { val_count: 8, test_count: 20 },
    "F1 @ IoU>=0.5, measured on the model's test images, not on this area",
  ],
  [
    { val_count: 8, test_count: 0 },
    "F1 @ IoU>=0.5, measured on the model's validation images, not on this area",
  ],
  [{ val_count: 0, test_count: 0 }, "F1 @ IoU>=0.5"],
  [undefined, "F1 @ IoU>=0.5"],
])(
  "names the metric plainly and explains it in the info tip: %o",
  (split, info) => {
    const model = {
      properties: {
        "fair:metrics": { f1: 0.8 },
        "fair:metrics_spec": [
          { key: "f1", name: "F1 @ IoU>=0.5", description: "" },
        ],
        "fair:split": split,
      },
    } as unknown as BaseModelStacItem;
    expect(modelAccuracy(model)).toEqual({ value: "F1 0.800", info });
  },
);

it("reports no accuracy without a model", () => {
  expect(modelAccuracy()).toEqual({ value: "Not reported" });
});

it.each([
  ["Caf%C3%A9 Maps", "Caf\u00e9 Maps"],
  ["Caf%c3%a9 Maps", "Caf\u00e9 Maps"],
  ["Caf%E9 Maps", "Caf%E9 Maps"],
])("shows the provider %s as %s", (provider, shown) => {
  expect(
    imageryDescription("https://tiles.example", [
      { provider } as OAMImageryItem,
    ]),
  ).toBe(shown);
});

it("decodes and joins the providers of a mosaic", () => {
  const images = ["%E2%80%9CCOLA%E2%80%9D%20100%", "HOTOSM", "HOTOSM"].map(
    (provider) => ({ provider }) as OAMImageryItem,
  );
  expect(imageryDescription("https://tiles.example", images)).toBe(
    "3 images, \u201cCOLA\u201d 100% and HOTOSM",
  );
});

import axios from "axios";
import { afterEach, expect, it, vi } from "vitest";
import { getImageryItems } from "@/features/dataset-catalog/api/imagery-items";

const area: GeoJSON.Polygon = {
  type: "Polygon",
  coordinates: [
    [
      [1, 2],
      [3, 2],
      [3, 4],
      [1, 2],
    ],
  ],
};
const image = (id: string, license: string, file = "a.tif") => ({
  id,
  collection: "openaerialmap",
  geometry: area,
  assets: { visual: { href: `https://s3/${file}` } },
  properties: { license },
});
const get = vi.spyOn(axios, "get");
const post = vi.spyOn(axios, "post");
afterEach(() => vi.resetAllMocks());
const licenses = async (url: string) =>
  (await getImageryItems(url, area, new AbortController().signal)).map(
    ({ license }) => license,
  );
const MOSAIC =
  "https://api.imagery.hotosm.org/raster/searches/abc123/tiles/WebMercatorQuad/{z}/{x}/{y}?assets=visual";

it.each([
  "https://tiles.imagery.hotosm.org/raster/collections/openaerialmap/items/62d8/tiles/WebMercatorQuad/{z}/{x}/{y}",
  "https://api.imagery.hotosm.org/raster/collections/openaerialmap/tiles/WebMercatorQuad/{z}/{x}/{y}?assets=visual&ids=62d8",
])("reads the image named in %s", async (url) => {
  get.mockResolvedValue({ data: image("62d8", "CC-BY-4.0") });
  expect(await licenses(url)).toEqual(["CC-BY-4.0"]);
  expect(get.mock.calls[0][0]).toMatch(
    /collections\/openaerialmap\/items\/62d8$/,
  );
});

it("reads every image of a mosaic", async () => {
  get.mockResolvedValue({ data: { search: { search: { ids: ["a", "b"] } } } });
  post.mockResolvedValue({
    data: { features: [image("a", "CC-BY-4.0"), image("b", "CC-BY-NC-4.0")] },
  });
  expect(await licenses(MOSAIC)).toEqual(["CC-BY-4.0", "CC-BY-NC-4.0"]);
  expect(post.mock.calls[0][1]).toMatchObject({ ids: ["a", "b"], limit: 2 });
});

it("gives nothing when the catalog misses an image of the mosaic", async () => {
  get.mockResolvedValue({ data: { search: { search: { ids: ["a", "b"] } } } });
  post.mockResolvedValue({ data: { features: [image("a", "CC-BY-4.0")] } });
  expect(await licenses(MOSAIC)).toEqual([]);
});

it.each([
  "https://tiles.openaerialmap.org/62d85d11d8499800053796c1/0/62d85d11d8499800053796c2/{z}/{x}/{y}",
  "https://titiler.hotosm.org/cog/tiles/{z}/{x}/{y}?url=https%3A%2F%2Fs3%2F62d85d11d8499800053796c2.tif",
])("finds the image by its file for %s", async (url) => {
  post.mockResolvedValue({
    data: {
      features: [
        image("other", "CC-BY-NC-4.0"),
        image("mine", "CC-BY-4.0", "62d85d11d8499800053796c2.tif"),
      ],
    },
  });
  expect(await licenses(url)).toEqual(["CC-BY-4.0"]);
  expect(post.mock.calls[0][1]).toMatchObject({ bbox: [1, 2, 3, 4] });
});

it("asks the catalog nothing about imagery it can't hold", async () => {
  expect(await licenses("https://tiles.example/{z}/{x}/{y}")).toEqual([]);
  expect(get).not.toHaveBeenCalled();
  expect(post).not.toHaveBeenCalled();
});

it("fails when the area holds more images than one search returns", async () => {
  post.mockResolvedValue({
    data: { features: Array(500).fill(image("other", "CC-BY-4.0")) },
  });
  await expect(
    licenses("https://tiles.example/62d85d11d8499800053796c2/{z}/{x}/{y}"),
  ).rejects.toThrow("Too many images");
});

it("takes the collection's license when its images carry none", async () => {
  const { license: _, ...properties } = image("77ab", "").properties;
  get
    .mockResolvedValueOnce({
      data: {
        ...image("77ab", ""),
        collection: "maxar-opendata",
        properties,
      },
    })
    .mockResolvedValueOnce({ data: { license: "CC-BY-NC-4.0" } });
  expect(
    await licenses(
      "https://api.imagery.hotosm.org/raster/collections/maxar-opendata/items/77ab/tiles/{z}/{x}/{y}",
    ),
  ).toEqual(["CC-BY-NC-4.0"]);
  expect(get.mock.calls[1][0]).toMatch(/collections\/maxar-opendata$/);
});

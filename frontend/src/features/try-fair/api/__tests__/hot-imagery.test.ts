import axios from "axios";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  getImageryEvents,
  getImageryPredictionTileUrl,
  imageryItemKey,
  parseImageryItemKey,
  searchImageryByEvent,
  searchImageryByTitle,
  toImageryItem,
} from "@/features/try-fair/api/hot-imagery";

vi.mock("axios");

const vantorFeature = {
  id: "B030001100EF5210",
  collection: "vantor-opendata",
  type: "Feature" as const,
  bbox: [85.1, 27.9, 85.2, 27.95] as [number, number, number, number],
  geometry: { type: "Point" as const, coordinates: [85.15, 27.92] },
  assets: { visual: { href: "https://example.org/visual.tif" } },
  properties: { title: "Nepal-Flooding-Aug-2026 - [POST] Vantor WV02 Image" },
};

describe("imagery item keys", () => {
  it("keeps a bare id for OpenAerialMap, so existing links still resolve", () => {
    expect(imageryItemKey({ id: "6a9f", collection: "openaerialmap" })).toBe(
      "6a9f",
    );
    expect(parseImageryItemKey("6a9f")).toEqual({
      id: "6a9f",
      collection: "openaerialmap",
    });
  });

  it("prefixes other collections and reads them back", () => {
    const key = imageryItemKey({
      id: "B030001100EF5210",
      collection: "vantor-opendata",
    });
    expect(key).toBe("vantor-opendata/B030001100EF5210");
    expect(parseImageryItemKey(key)).toEqual({
      id: "B030001100EF5210",
      collection: "vantor-opendata",
    });
  });
});

describe("toImageryItem", () => {
  it("reads NOAA's event and dates it by its datetime", () => {
    const item = toImageryItem({
      ...vantorFeature,
      collection: "noaa-emergency-response",
      properties: {
        title: "Untitled Image",
        datetime: "2020-03-11T00:00:00Z",
        event: "Nashville Tornado",
      },
    });
    expect(item.event).toBe("Nashville Tornado");
    expect(item.acquiredAt).toBe("2020-03-11T00:00:00Z");
  });

  it("keeps a Vantor phase and drops an unknown one", () => {
    const phase = (value: string) =>
      toImageryItem({
        ...vantorFeature,
        properties: { ...vantorFeature.properties, phase: value },
      }).phase;
    expect(phase("post")).toBe("post");
    expect(phase("pre")).toBe("pre");
    expect(phase("during")).toBeUndefined();
  });

  it("keeps the item's collection for its tile URLs", () => {
    const item = toImageryItem(vantorFeature);
    expect(item.collection).toBe("vantor-opendata");
    expect(
      getImageryPredictionTileUrl(item.id, item.assetName, item.collection),
    ).toContain("/collections/vantor-opendata/items/B030001100EF5210/tiles/");
  });

  it("renders NOAA imagery from its cog asset, as it has no visual one", () => {
    const item = toImageryItem({
      ...vantorFeature,
      collection: "noaa-emergency-response",
      assets: { cog: { href: "https://example.org/noaa.tif" } },
    });
    expect(item.assetName).toBe("cog");
  });
});

describe("searchImageryByTitle", () => {
  beforeEach(() => vi.clearAllMocks());

  it("searches titles case-insensitively in every imagery collection but the elevation model", async () => {
    (axios.post as ReturnType<typeof vi.fn>).mockResolvedValue({
      data: { type: "FeatureCollection", features: [vantorFeature] },
    });

    const items = await searchImageryByTitle("Kroo_Bay 100%");

    const [, body] = (axios.post as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(body.collections).toEqual(
      expect.arrayContaining(["openaerialmap", "vantor-opendata"]),
    );
    expect(body.collections).not.toContain("cop-dem-glo-30");
    expect(body.filter).toEqual({
      op: "like",
      args: [
        { op: "casei", args: [{ property: "title" }] },
        { op: "casei", args: ["%Kroo\\_Bay 100\\%%"] },
      ],
    });
    expect(items[0].collection).toBe("vantor-opendata");
  });
});

describe("imagery events", () => {
  beforeEach(() => vi.clearAllMocks());
  // Answers GET requests from a URL-to-body table.
  const serve = (bodies: Record<string, unknown>) =>
    (axios.get as ReturnType<typeof vi.fn>).mockImplementation(
      async (url: string) => {
        if (!(url in bodies)) throw new Error(`Unexpected GET ${url}`);
        return { data: bodies[url] };
      },
    );

  it("lists the events of the providers' catalogs that HOT's collections derive from", async () => {
    const vantor = "https://vantor.example/events/catalog.json";
    const planet = "https://planet.example/disasterdata/catalog.json";
    serve({
      "https://api.imagery.hotosm.org/stac/collections/vantor-opendata": {
        links: [{ rel: "derived_from", href: vantor }],
      },
      "https://api.imagery.hotosm.org/stac/collections/planet-opendata": {
        links: [{ rel: "derived_from", href: planet }],
      },
      [vantor]: {
        links: [
          { rel: "self", href: vantor },
          {
            rel: "child",
            href: "https://vantor.example/events/Nepal-Flooding-Aug-2026/collection.json",
          },
        ],
      },
      [planet]: {
        links: [
          {
            rel: "child",
            href: "./nepal-flash-flood-2026-08-26/catalog.json",
            title:
              "Planet Crisis Response - Bhote Koshi Outburst Flood, Nepal (2026)",
          },
        ],
      },
    });

    expect(await getImageryEvents()).toEqual([
      {
        title: "Nepal-Flooding-Aug-2026",
        url: "https://vantor.example/events/Nepal-Flooding-Aug-2026/collection.json",
        collection: "vantor-opendata",
      },
      {
        title: "Bhote Koshi Outburst Flood, Nepal (2026)",
        url: "https://planet.example/disasterdata/nepal-flash-flood-2026-08-26/catalog.json",
        collection: "planet-opendata",
      },
    ]);
  });

  it("searches HOT's catalog for the ids of an event's items, however deep they nest", async () => {
    const event = "https://planet.example/flood/catalog.json";
    serve({
      [event]: {
        links: [
          { rel: "child", href: "./post-event/catalog.json" },
          { rel: "item", href: "./B030001100EF5210.json" },
        ],
      },
      "https://planet.example/flood/post-event/catalog.json": {
        links: [
          { rel: "item", href: "./items/20261011_0503/20261011_0503.json" },
          { rel: "item", href: "../B030001100EF5210.json" },
        ],
      },
    });
    (axios.post as ReturnType<typeof vi.fn>).mockResolvedValue({
      data: { type: "FeatureCollection", features: [vantorFeature] },
    });

    const items = await searchImageryByEvent({
      title: "Flood",
      url: event,
      collection: "planet-opendata",
    });

    expect(axios.post).toHaveBeenCalledWith(
      "https://api.imagery.hotosm.org/stac/search",
      {
        collections: ["planet-opendata"],
        ids: ["B030001100EF5210", "20261011_0503"],
        limit: 2,
      },
      { signal: undefined },
    );
    expect(items[0].id).toBe("B030001100EF5210");
  });

  it("finds nothing for an event without items, without searching", async () => {
    const event = "https://vantor.example/events/Empty/collection.json";
    serve({ [event]: { links: [] } });

    expect(
      await searchImageryByEvent({
        title: "Empty",
        url: event,
        collection: "vantor-opendata",
      }),
    ).toEqual([]);
    expect(axios.post).not.toHaveBeenCalled();
  });
});

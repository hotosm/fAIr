import axios from "axios";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  fetchOSMFeatures,
  postpassGeoJSONUrl,
  resolveGeoJSONInputs,
} from "@/features/try-fair/api/model-input-sources";
import { apiClient } from "@/services";
import type { GeoJSONInput } from "@/features/try-fair/utils/model-inputs";

vi.mock("axios");
vi.mock("@/services", () => ({
  API_ENDPOINTS: {
    UPLOAD_PREDICTION_INPUT: "/predictions/uploads/",
    GET_OFFLINE_PREDICTION_RESULT: (id: number) => `predictions/${id}/result/`,
  },
  apiClient: { post: vi.fn(), get: vi.fn() },
}));
vi.mock("@/features/user-profile/api/get-predictions", () => ({
  getSinglePrediction: vi.fn(),
}));

const buildings: GeoJSONInput = {
  key: "buildings_geojson_uri",
  label: "Buildings",
  noun: "footprints",
  items: "buildings",
  osmTags: { building: ["*"], "destroyed:building": ["*"] },
  geometryType: "polygon",
};
const bbox: [number, number, number, number] = [85.147, 27.923, 85.15, 27.926];

describe("postpassGeoJSONUrl", () => {
  it("asks for the tagged polygons and closed lines in the bbox", () => {
    const sql = new URL(
      postpassGeoJSONUrl(buildings.osmTags, "polygon", bbox),
    ).searchParams.get("data");
    expect(sql).toContain("FROM postpass_polygon");
    expect(sql).toContain("FROM postpass_line");
    expect(sql).toContain(
      "(tags ? 'building' OR tags ? 'destroyed:building') AND geom && ST_MakeEnvelope(85.147, 27.923, 85.15, 27.926, 4326)",
    );
  });

  it("filters listed values and escapes quotes", () => {
    const sql = new URL(
      postpassGeoJSONUrl({ highway: ["primary", "o'neil"] }, "line", bbox),
    ).searchParams.get("data");
    expect(sql).toContain("tags->>'highway' IN ('primary', 'o''neil')");
    expect(sql).toContain("FROM postpass_line");
    expect(sql).not.toContain("UNION");
  });
});

describe("resolveGeoJSONInputs", () => {
  beforeEach(() => vi.clearAllMocks());

  it("exports from the Raw Data API by default and returns the file URL", async () => {
    (axios.post as ReturnType<typeof vi.fn>).mockResolvedValue({
      data: { task_id: "task-1" },
    });
    (axios.get as ReturnType<typeof vi.fn>).mockResolvedValue({
      data: {
        status: "SUCCESS",
        result: { download_url: "https://s3.example.org/export.geojson" },
      },
    });

    const urls = await resolveGeoJSONInputs([buildings], {}, bbox);

    expect(urls).toEqual({
      buildings_geojson_uri: "https://s3.example.org/export.geojson",
    });
    const [, body] = (axios.post as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(body.filters).toEqual({
      tags: {
        all_geometry: {
          join_or: { building: [], "destroyed:building": [] },
        },
      },
    });
    expect(body.geometryType).toEqual(["polygon"]);
    expect((axios.get as ReturnType<typeof vi.fn>).mock.calls[0][0]).toMatch(
      /\/tasks\/status\/task-1\/$/,
    );
  });

  it("fails when the export fails", async () => {
    (axios.post as ReturnType<typeof vi.fn>).mockResolvedValue({
      data: { task_id: "task-2" },
    });
    (axios.get as ReturnType<typeof vi.fn>).mockResolvedValue({
      data: { status: "FAILURE" },
    });

    await expect(resolveGeoJSONInputs([buildings], {}, bbox)).rejects.toThrow(
      "Couldn't fetch from OpenStreetMap",
    );
  });

  it("passes links and uploaded files through, and builds Postpass URLs without a request", async () => {
    const link = await resolveGeoJSONInputs(
      [buildings],
      {
        buildings_geojson_uri: {
          source: "link",
          url: "https://example.org/b.geojson",
        },
      },
      bbox,
    );
    const postpass = await resolveGeoJSONInputs(
      [buildings],
      { buildings_geojson_uri: { source: "postpass" } },
      bbox,
    );

    expect(link.buildings_geojson_uri).toBe("https://example.org/b.geojson");
    expect(postpass.buildings_geojson_uri).toMatch(
      /^https:\/\/postpass\.geofabrik\.de\/api\/interpreter\?data=/,
    );
    expect(axios.post).not.toHaveBeenCalled();
  });

  it.each([
    ["raw-data", { osmTags: {} }],
    ["postpass", { osmTags: {} }],
    ["raw-data", { geometryType: null }],
  ] as const)(
    "refuses an OpenStreetMap %s source when the model lacks %o",
    async (source, missing) => {
      await expect(
        resolveGeoJSONInputs(
          [{ ...buildings, ...missing }],
          { buildings_geojson_uri: { source } },
          bbox,
        ),
      ).rejects.toThrow(
        "doesn't say which OpenStreetMap data to fetch for buildings",
      );
      expect(axios.post).not.toHaveBeenCalled();
    },
  );

  it("queries the tags edited in the source instead of the model's", async () => {
    (axios.post as ReturnType<typeof vi.fn>).mockResolvedValue({
      data: { task_id: "task-3" },
    });
    (axios.get as ReturnType<typeof vi.fn>).mockResolvedValue({
      data: {
        status: "SUCCESS",
        result: { download_url: "https://s3.example.org/edited.geojson" },
      },
    });
    const tags = { building: ["*"], "ruins:building": ["*"] };

    const rawData = await resolveGeoJSONInputs(
      [buildings],
      { buildings_geojson_uri: { source: "raw-data", tags } },
      bbox,
    );
    const postpass = await resolveGeoJSONInputs(
      [buildings],
      { buildings_geojson_uri: { source: "postpass", tags } },
      bbox,
    );

    expect(rawData.buildings_geojson_uri).toBe(
      "https://s3.example.org/edited.geojson",
    );
    const [, body] = (axios.post as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(body.filters.tags.all_geometry.join_or).toEqual({
      building: [],
      "ruins:building": [],
    });
    const sql = new URL(postpass.buildings_geojson_uri).searchParams.get(
      "data",
    );
    expect(sql).toContain("tags ? 'ruins:building'");
    expect(sql).not.toContain("destroyed:building");
  });

  it("reuses a Raw Data export fetched in the dialog for the same tags and area", async () => {
    const area: [number, number, number, number] = [1, 2, 3, 4];
    (axios.post as ReturnType<typeof vi.fn>).mockResolvedValue({
      data: { task_id: "task-4" },
    });
    (axios.get as ReturnType<typeof vi.fn>).mockImplementation(
      async (url: string) =>
        url.includes("/tasks/status/")
          ? {
              data: {
                status: "SUCCESS",
                result: {
                  download_url: "https://s3.example.org/fetched.geojson",
                },
              },
            }
          : { data: { type: "FeatureCollection", features: [] } },
    );

    await fetchOSMFeatures("raw-data", buildings.osmTags, "polygon", area);
    const urls = await resolveGeoJSONInputs([buildings], {}, area);

    expect(urls.buildings_geojson_uri).toBe(
      "https://s3.example.org/fetched.geojson",
    );
    expect(axios.post).toHaveBeenCalledTimes(1);
  });

  it("sends a map request's stable result link, not an expiring one", async () => {
    (apiClient.get as ReturnType<typeof vi.fn>).mockResolvedValue({
      data: {
        geojson: "https://minio.example.org/12.geojson?sig",
        input_url:
          "https://api.example.org/api/v1/predictions/12/result.geojson?token=t",
      },
    });
    const urls = await resolveGeoJSONInputs(
      [buildings],
      {
        buildings_geojson_uri: {
          source: "map-request",
          id: 12,
          name: "Trishuli",
        },
      },
      bbox,
    );
    expect(apiClient.get).toHaveBeenCalledWith("predictions/12/result/");
    expect(urls.buildings_geojson_uri).toBe(
      "https://api.example.org/api/v1/predictions/12/result.geojson?token=t",
    );
  });

  it("reports only the inputs that need a request before the model can run", async () => {
    const onFetch = vi.fn();
    await resolveGeoJSONInputs(
      [buildings],
      {
        buildings_geojson_uri: {
          source: "link",
          url: "https://example.org/b.geojson",
        },
      },
      bbox,
      undefined,
      onFetch,
    );
    await resolveGeoJSONInputs(
      [buildings],
      { buildings_geojson_uri: { source: "postpass" } },
      bbox,
      undefined,
      onFetch,
    );
    expect(onFetch).not.toHaveBeenCalled();

    (axios.post as ReturnType<typeof vi.fn>).mockResolvedValue({
      data: { task_id: "task-5" },
    });
    (axios.get as ReturnType<typeof vi.fn>).mockImplementation(
      async (url: string) =>
        url.includes("/tasks/status/")
          ? {
              data: {
                status: "SUCCESS",
                result: { download_url: "https://s3.example.org/new.geojson" },
              },
            }
          : { data: { type: "FeatureCollection", features: [] } },
    );
    const area: [number, number, number, number] = [5, 6, 7, 8];
    await resolveGeoJSONInputs([buildings], {}, area, undefined, onFetch);
    expect(onFetch.mock.calls).toEqual([
      [buildings, false],
      [buildings, true],
    ]);

    onFetch.mockClear();
    await fetchOSMFeatures("raw-data", buildings.osmTags, "polygon", area);
    await resolveGeoJSONInputs([buildings], {}, area, undefined, onFetch);
    expect(onFetch).not.toHaveBeenCalled();
  });
});

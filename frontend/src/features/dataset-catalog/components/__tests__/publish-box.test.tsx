import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import axios from "axios";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  PublishDatasetDialog,
  PublishDialog,
} from "@/features/dataset-catalog/components/publish-box";
import type { PredictionRow } from "@/features/dataset-catalog/types";
import { apiClient, stacClient } from "@/services";

vi.mock("@/utils", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/utils")>()),
  showSuccessToast: vi.fn(),
}));

const tileFields = vi.hoisted(() => ({ value: {} as Record<string, string> }));
vi.mock("pmtiles", async (importOriginal) => ({
  ...(await importOriginal<typeof import("pmtiles")>()),
  PMTiles: class {
    getMetadata = async () => ({
      vector_layers: [{ fields: tileFields.value }],
    });
  },
}));

vi.mock("@/components/ui/form", () => ({
  Select: ({
    label,
    defaultValue,
    options,
    handleChange,
  }: {
    label: string;
    defaultValue: string;
    options: { name: string; value: string }[];
    handleChange: (value: string) => void;
  }) => (
    <label>
      {label}
      <select
        value={defaultValue}
        onChange={(event) => handleChange(event.target.value)}
      >
        <option value="" />
        {options.map(({ name, value }) => (
          <option key={value} value={value}>
            {name}
          </option>
        ))}
      </select>
    </label>
  ),
}));

const client = new QueryClient({
  defaultOptions: { queries: { retry: false } },
});
const post = vi.spyOn(apiClient, "post").mockResolvedValue({ data: {} });

vi.spyOn(stacClient, "get").mockResolvedValue({
  data: {
    features: [
      {
        properties: { license: "other" },
        links: [
          {
            rel: "license",
            href: "https://creativecommons.org/licenses/by-nc-sa/4.0/",
          },
        ],
      },
    ],
  },
});
const result = { osm_id: null as number | null };
vi.stubGlobal(
  "fetch",
  vi.fn(async () => Response.json({ features: [{ properties: result }] })),
);

const prediction = (isPrivate: boolean, image: string, featureCount = 1) =>
  ({
    id: 16,
    visibility: isPrivate ? "private" : "public",
    imagery: { image },
    local_model_stac_id: "damage",
    feature_count: featureCount,
    assets: {
      geojson: "https://s3/a.geojson",
      pmtiles: "https://s3/a.pmtiles",
    },
  }) as unknown as PredictionRow;

const CATALOG_IMAGE =
  "https://api.imagery.hotosm.org/raster/collections/openaerialmap/items/62d8/tiles/{z}/{x}/{y}";
const getImage = vi.spyOn(axios, "get").mockResolvedValue({
  data: {
    id: "62d8",
    collection: "openaerialmap",
    geometry: { type: "Point", coordinates: [0, 0] },
    assets: {},
    properties: { license: "CC-BY-4.0" },
  },
});

const renderBox = (
  isPrivate: boolean,
  image = CATALOG_IMAGE,
  featureCount = 1,
) =>
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <PublishDialog
          isOpened
          onClose={() => {}}
          prediction={prediction(isPrivate, image, featureCount)}
          showLink
        />
      </MemoryRouter>
    </QueryClientProvider>,
  );

afterEach(() => {
  cleanup();
  post.mockClear();
  client.clear();
  result.osm_id = null;
  tileFields.value = {};
});

describe("PublishDialog", () => {
  it("publishes a private prediction and refreshes both pages", async () => {
    const invalidate = vi.spyOn(client, "invalidateQueries");
    renderBox(true);
    expect(screen.queryByRole("link")).toBeNull();

    fireEvent.change(screen.getByRole("textbox"), {
      target: { value: " Clouds in the north. " },
    });
    const publish = screen.getByRole("button", { name: "Publish prediction" });
    await waitFor(() => expect(publish).toBeEnabled());
    fireEvent.click(publish);

    await waitFor(() =>
      expect(post).toHaveBeenCalledWith("predictions/16/publish/", {
        license: "CC-BY-4.0",
        note: "Clouds in the north.",
      }),
    );
    await waitFor(() =>
      expect(
        invalidate.mock.calls.map(([filters]) => filters?.queryKey),
      ).toEqual([
        ["catalog", "predictions"],
        ["prediction"],
        ["offline-predictions"],
      ]),
    );
  });

  it("warns about source licenses the owner's choice should respect", async () => {
    renderBox(true);
    expect(
      await screen.findByText("Model: non-commercial"),
    ).toBeInTheDocument();
    expect(screen.queryByText("Imagery: non-commercial")).toBeNull();
  });

  it("waits for the imagery license and says when it could not be loaded", async () => {
    let fail = (_: Error) => {};
    getImage.mockReturnValueOnce(new Promise((_, reject) => (fail = reject)));
    renderBox(true);
    const publish = screen.getByRole("button", { name: "Publish prediction" });
    expect(publish).toBeDisabled();

    fail(new Error("502"));
    expect(
      await screen.findByText("Imagery: license could not be loaded"),
    ).toBeInTheDocument();
    expect(screen.getByText("Imagery license")).toBeInTheDocument();
  });

  it("needs the license of imagery the catalog doesn't hold", async () => {
    renderBox(true, "https://tiles.example/{z}/{x}/{y}");
    const license = await screen.findByLabelText("Imagery license");
    await screen.findByText("Model: non-commercial");
    const publish = screen.getByRole("button", { name: "Publish prediction" });
    expect(publish).toBeDisabled();

    fireEvent.change(license, { target: { value: "CC-BY-SA-4.0" } });
    await waitFor(() => expect(publish).toBeEnabled());
    fireEvent.click(publish);

    await waitFor(() =>
      expect(post).toHaveBeenCalledWith("predictions/16/publish/", {
        license: "CC-BY-4.0",
        note: "",
        imagery_license: "CC-BY-SA-4.0",
      }),
    );
  });

  it("waits for the result, which decides the license", async () => {
    let load = (_: Response) => {};
    vi.mocked(fetch).mockReturnValueOnce(
      new Promise((resolve) => (load = resolve)),
    );
    renderBox(true);
    await screen.findByText("Model: non-commercial");
    const publish = screen.getByRole("button", { name: "Publish prediction" });
    expect(publish).toBeDisabled();

    load(Response.json({ features: [{ properties: result }] }));
    await waitFor(() => expect(publish).toBeEnabled());
  });

  it("publishes shapes from OpenStreetMap only under ODbL", async () => {
    result.osm_id = 5;
    renderBox(true);
    await screen.findByText("ODbL 1.0 (OpenStreetMap shapes)");
    const publish = screen.getByRole("button", { name: "Publish prediction" });
    await waitFor(() => expect(publish).toBeEnabled());
    fireEvent.click(publish);

    await waitFor(() =>
      expect(post).toHaveBeenCalledWith("predictions/16/publish/", {
        license: "ODbL-1.0",
        note: "",
      }),
    );
  });

  it("reads OpenStreetMap shapes of a large result from its tiles, not its GeoJSON", async () => {
    tileFields.value = { osm_id: "Number", class: "String" };
    vi.mocked(fetch).mockClear();
    renderBox(true, CATALOG_IMAGE, 227056);

    await screen.findByText("ODbL 1.0 (OpenStreetMap shapes)");
    expect(vi.mocked(fetch)).not.toHaveBeenCalledWith("https://s3/a.geojson");
  });

  it("links a published one to its page in Datasets and can unpublish it", async () => {
    renderBox(false);
    expect(
      screen.getByRole("link", { name: "View in Datasets" }),
    ).toHaveAttribute("href", "/datasets/predictions/16");

    fireEvent.click(screen.getByRole("button", { name: "Unpublish" }));

    await waitFor(() =>
      expect(post).toHaveBeenCalledWith("predictions/16/unpublish/", undefined),
    );
  });
});

describe("PublishDatasetDialog", () => {
  const renderDataset = (
    isPrivate: boolean,
    needsImageryLicense = false,
    isLoadingLicense = false,
  ) =>
    render(
      <QueryClientProvider client={client}>
        <PublishDatasetDialog
          isOpened
          onClose={() => {}}
          dataset={{ id: 42, isPrivate }}
          needsImageryLicense={needsImageryLicense}
          isLoadingLicense={isLoadingLicense}
        />
      </QueryClientProvider>,
    );
  const publishButton = () =>
    screen.getByRole("button", { name: "Publish dataset" });

  it("publishes a private dataset and refreshes the datasets", async () => {
    const invalidate = vi.spyOn(client, "invalidateQueries");
    invalidate.mockClear();
    renderDataset(true);
    expect(screen.queryByLabelText("Imagery license")).toBeNull();
    fireEvent.click(publishButton());

    await waitFor(() =>
      expect(post).toHaveBeenCalledWith("datasets/42/publish/", {}),
    );
    await waitFor(() =>
      expect(invalidate).toHaveBeenCalledWith({
        queryKey: ["catalog", "training"],
      }),
    );
  });

  it("asks for the imagery license when it is unknown", async () => {
    renderDataset(true, true);
    expect(publishButton()).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Imagery license"), {
      target: { value: "CC-BY-4.0" },
    });
    fireEvent.click(publishButton());

    await waitFor(() =>
      expect(post).toHaveBeenCalledWith("datasets/42/publish/", {
        imagery_license: "CC-BY-4.0",
      }),
    );
  });

  it("waits for the imagery license to load", () => {
    renderDataset(true, false, true);
    expect(publishButton()).toBeDisabled();
  });

  it("unpublishes a public dataset", async () => {
    renderDataset(false);
    fireEvent.click(screen.getByRole("button", { name: "Unpublish" }));

    await waitFor(() =>
      expect(post).toHaveBeenCalledWith("datasets/42/unpublish/", undefined),
    );
  });
});

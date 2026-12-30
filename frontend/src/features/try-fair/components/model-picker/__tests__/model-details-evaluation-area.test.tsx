import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ModelDetailsDialog } from "@/features/try-fair/components/model-picker/model-details-dialog";
import { TrainingAreaMap } from "@/features/try-fair/components/model-picker/model-card-extras";
import type { BaseModelStacItem } from "@/features/try-fair/api/stac";
import type { APIBaseModelItem } from "@/features/try-fair/types/data-types";

vi.mock("@/components/ui/dialog", () => ({
  Dialog: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));

const get = vi.hoisted(() => vi.fn());
vi.mock("@/services", async () => ({
  apiClient: { get },
  API_ENDPOINTS: (await import("@/services/api-routes")).API_ENDPOINTS,
}));

vi.mock("@/features/try-fair/hooks/use-modal-map", () => ({
  useModalMap: () => ({ mapContainerRef: { current: null }, map: null }),
}));

const SPLITS_HREF = "https://data.example/splits.geojson";
const DATASET_HREF = "https://stac.example/collections/datasets/items/freetown";
const IMAGERY =
  "https://tiles.imagery.hotosm.org/raster/collections/openaerialmap/items/abc/tiles/WebMercatorQuad/{z}/{x}/{y}";

const square = (west: number, south: number, east: number, north: number) => ({
  type: "Polygon",
  coordinates: [
    [
      [west, south],
      [east, south],
      [east, north],
      [west, north],
      [west, south],
    ],
  ],
});

const item = {
  id: "freetown-buildings",
  geometry: square(-13.24, 8.473, -13.235, 8.478),
  links: [{ rel: "derived_from", href: DATASET_HREF }],
  assets: { splits: { href: SPLITS_HREF } },
  properties: { title: "Freetown buildings", keywords: [] },
} as unknown as BaseModelStacItem;

const respondWith = (sourceImagery: string | undefined) =>
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const body =
      String(input) === SPLITS_HREF
        ? {
            type: "FeatureCollection",
            features: [
              {
                type: "Feature",
                properties: { "ml-aoi:split": "train" },
                geometry: square(-13.24, 8.473, -13.235, 8.478),
              },
              {
                type: "Feature",
                properties: { "ml-aoi:split": "validate" },
                geometry: square(-13.2385, 8.4737, -13.2358, 8.4751),
              },
            ],
          }
        : { properties: { "fair:source_imagery": sourceImagery } };
    return new Response(JSON.stringify(body));
  });

const withQueries = (children: ReactNode, client = new QueryClient()) => (
  <QueryClientProvider client={client}>{children}</QueryClientProvider>
);

beforeEach(() => {
  vi.restoreAllMocks();
  get.mockReset();
  get.mockResolvedValue({ data: { results: [] } });
});
afterEach(cleanup);

describe("Open in Map", () => {
  it("hands over the validation area and the imagery its labels were traced on", async () => {
    respondWith(IMAGERY);
    const onGoToArea = vi.fn();
    render(
      withQueries(<TrainingAreaMap item={item} onGoToArea={onGoToArea} />),
    );

    fireEvent.click(await screen.findByText("Open in Map"));

    expect(onGoToArea).toHaveBeenCalledWith({
      bounds: [-13.2385, 8.4737, -13.2358, 8.4751],
      imageryUrl: IMAGERY,
    });
  });

  it("links the dataset page instead when the user can open the model's dataset", async () => {
    respondWith(IMAGERY);
    get.mockResolvedValue({
      data: { results: [{ id: 25, stac_id: "freetown" }] },
    });
    render(withQueries(<TrainingAreaMap item={item} onGoToArea={vi.fn()} />));

    expect(
      await screen.findByRole("link", { name: "View dataset" }),
    ).toHaveAttribute("href", "/datasets/25");
    expect(screen.getByRole("link", { name: "View dataset" })).toHaveAttribute(
      "target",
      "_blank",
    );
    expect(get).toHaveBeenCalledWith(
      "datasets/",
      expect.objectContaining({ params: { search: "freetown" } }),
    );
    expect(screen.queryByText("Open in Map")).toBeNull();
  });

  it("keeps Open in Map when the dataset lookup fails", async () => {
    respondWith(IMAGERY);
    get.mockRejectedValue(new Error("offline"));
    render(withQueries(<TrainingAreaMap item={item} onGoToArea={vi.fn()} />));

    expect(await screen.findByText("Open in Map")).toBeInTheDocument();
  });

  it("tells the split areas apart from the basemap's lines", async () => {
    respondWith(IMAGERY);
    render(withQueries(<TrainingAreaMap item={item} />));

    expect(
      await screen.findByText(/Other lines belong to the basemap/),
    ).toBeInTheDocument();
  });

  it("credits OpenStreetMap and HOT's basemap style under the map", async () => {
    respondWith(IMAGERY);
    render(withQueries(<TrainingAreaMap item={item} />));

    expect(
      await screen.findByRole("link", { name: "OpenStreetMap" }),
    ).toHaveAttribute("href", "https://www.openstreetmap.org/copyright");
    expect(screen.getByRole("link", { name: "HOT" })).toHaveAttribute(
      "href",
      "https://www.hotosm.org",
    );
  });

  it.each([
    ["records no imagery", undefined],
    ["records a non-https imagery link", "javascript:alert(1)//{z}/{x}/{y}"],
  ])("is hidden when the dataset %s", async (_case, sourceImagery) => {
    respondWith(sourceImagery);
    const client = new QueryClient();
    render(
      withQueries(<TrainingAreaMap item={item} onGoToArea={vi.fn()} />, client),
    );

    await screen.findByText("Data splits");
    await waitFor(() =>
      expect(
        client.getQueryState(["model-dataset-imagery", DATASET_HREF])?.status,
      ).toBe("success"),
    );
    expect(screen.queryByText("Open in Map")).toBeNull();
  });
});

describe("accuracy without a published area", () => {
  it("says the area the scores were measured on is not published", () => {
    const model = {
      stac_item_id: "freetown-trees",
      name: "Freetown trees",
      category: "trees",
      is_pinned: false,
      visibility: "public",
      star_count: 0,
      stac: {
        id: "freetown-trees",
        links: [],
        assets: {},
        properties: {
          title: "Freetown trees",
          keywords: [],
          "fair:metrics": { f1: 0.611 },
          "fair:metrics_spec": [{ key: "f1", name: "F1", description: "" }],
        },
      },
    } as unknown as APIBaseModelItem;
    render(
      <ModelDetailsDialog
        model={model}
        source="base"
        isSelected={false}
        onClose={vi.fn()}
        onUseModel={vi.fn()}
      />,
    );

    expect(screen.getByText("0.611")).toBeInTheDocument();
    expect(
      screen.getByText(
        "The area these scores were measured on is not published for this model.",
      ),
    ).toBeInTheDocument();
  });
});

describe("world-wide split areas", () => {
  it("hides the map when the split areas fail to load", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response("", { status: 404 }),
    );
    const client = new QueryClient();
    const { container } = render(
      withQueries(
        <TrainingAreaMap
          item={
            {
              ...item,
              geometry: square(-155, -35, 139, 40),
            } as unknown as BaseModelStacItem
          }
        />,
        client,
      ),
    );

    await waitFor(() =>
      expect(
        client.getQueryState(["model-split-areas", SPLITS_HREF])?.status,
      ).toBe("error"),
    );
    expect(container).toBeEmptyDOMElement();
  });
});

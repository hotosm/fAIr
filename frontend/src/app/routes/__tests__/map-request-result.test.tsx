import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { TryFairMapOutputType } from "@/enums";
import { NO_RESULT_FILTER } from "@/features/user-profile/components/map-requests/result-filters";
import type { FeatureFeedbackState } from "@/features/feedback";

const mappingMode = vi.hoisted(() => ({ value: "advanced" }));
const screenSize = vi.hoisted(() => ({ isSmallViewport: false }));
vi.mock("@/hooks/use-screen-size", () => ({ default: () => screenSize }));
const results = vi.hoisted(() => ({
  value: undefined as GeoJSON.FeatureCollection | undefined,
}));
const geoJSONDowloader = vi.hoisted(() => vi.fn());
vi.mock("@/utils/geo/geo-utils", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/utils/geo/geo-utils")>()),
  geoJSONDowloader,
}));
const showSuccessToast = vi.hoisted(() => vi.fn());
const auth = vi.hoisted(() => ({ isAuthenticated: true }));
vi.mock("@/app/providers/auth-provider", () => ({
  useAuth: () => ({
    isAuthenticated: auth.isAuthenticated,
    user: { osm_id: 7 },
  }),
}));
vi.mock("@/utils", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/utils")>()),
  showSuccessToast,
}));

vi.mock("@/features/try-fair/hooks/use-try-fair-params", () => ({
  useTryFairParams: () => ({ mappingMode: mappingMode.value }),
}));
const mapProps = vi.hoisted(() => ({
  canMark: false,
  tilesUrl: undefined as string | undefined,
  showLayers: undefined as boolean | undefined,
  filter: undefined as unknown,
}));
const resultUrls = vi.hoisted(() => [] as (string | undefined)[]);
const stacItem = vi.hoisted(() => ({ value: undefined as unknown }));
vi.mock("@/features/try-fair/hooks/use-base-models", () => ({
  useStacModelItem: () => ({ data: stacItem.value }),
}));
vi.mock(
  "@/features/user-profile/components/map-requests/map-request-result-map",
  () => ({
    MapRequestResultMap: (props: {
      canMark: boolean;
      tilesUrl?: string;
      showLayers?: boolean;
      filter: unknown;
      belowLegend?: ReactNode;
    }) => {
      mapProps.canMark = props.canMark;
      mapProps.tilesUrl = props.tilesUrl;
      mapProps.showLayers = props.showLayers;
      mapProps.filter = props.filter;
      return <>{props.belowLegend}</>;
    },
    useResultFeatures: (url?: string) => {
      resultUrls.push(url);
      return { data: results.value };
    },
    useShownResultFeatures: () => results.value ?? null,
    resultFitBox: () => [0, 0, 1, 1],
  }),
);
const prediction = vi.hoisted(() => ({ value: undefined as unknown }));
vi.mock("@/features/user-profile/hooks/use-predictions", () => ({
  useGetSinglePrediction: () => ({
    data: prediction.value,
    isPending: false,
    isError: false,
  }),
}));
vi.mock("@/features/try-fair/hooks/use-oam-item", () => ({
  useOAMItem: () => ({ item: null }),
}));
const feedbackContexts = vi.hoisted(() => [] as unknown[]);
vi.mock("@/features/feedback", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/features/feedback")>()),
  useFeatureFeedback: (_: unknown, context: unknown) => {
    feedbackContexts.push(context);
    const none = { type: "FeatureCollection", features: [] };
    return { validFeatures: none, invalidFeatures: none, selectedIds: [] };
  },
}));
const lookups = vi.hoisted(() => ({
  base: vi.fn(() => ({
    data: { results: [{ stac_item_id: "trees-base", name: "Trees" }] },
  })),
  local: vi.fn(() => ({ data: { results: [] } })),
}));
vi.mock("@/features/try-fair/api/features-to-map", () => ({
  useGetAPIBaseModelById: lookups.base,
  useGetAPILocalModelById: lookups.local,
}));
vi.mock(
  "@/features/try-fair/components/model-picker/model-details-dialog",
  () => ({
    ModelDetailsDialog: ({
      model,
      onUseModel,
    }: {
      model: { name: string } | null;
      onUseModel?: unknown;
    }) =>
      model ? (
        <div role="dialog">
          {model.name}
          {onUseModel ? " usable" : ""}
        </div>
      ) : null,
  }),
);

const { ResultInfoCard, MapRequestResultPage } =
  await import("@/app/routes/map-request-result");

const renderCard = (imageryLink = "", inputImagery?: Record<string, string>) =>
  render(
    <ResultInfoCard
      imageryName="Freetown"
      imageryLink={imageryLink}
      inputImagery={inputImagery}
      featureMapped="Trees"
      modelName="Trees"
      modelStacId="trees-base"
      outputType={TryFairMapOutputType.POLYGON}
      onOutputTypeChange={vi.fn()}
      zoom={20}
      params={{ confidence_threshold: 0.5 }}
      showDownloadResult={false}
      predictionId={1}
      feedback={null}
      filter={NO_RESULT_FILTER}
      onFilterChange={vi.fn()}
      mapAgainHref="/try-fair"
    />,
    { wrapper: MemoryRouter },
  );

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  mappingMode.value = "advanced";
  auth.isAuthenticated = true;
  results.value = undefined;
  stacItem.value = undefined;
  prediction.value = undefined;
  feedbackContexts.length = 0;
  mapProps.canMark = false;
  mapProps.showLayers = undefined;
  screenSize.isSmallViewport = false;
  mapProps.filter = undefined;
});

describe("ResultInfoCard model", () => {
  it("opens the model details in Advanced mode, without the use action", () => {
    renderCard();
    fireEvent.click(screen.getByRole("button", { name: "Trees" }));
    expect(screen.getByRole("dialog")).toHaveTextContent(/^Trees$/);
    expect(
      screen.getByRole("group", { name: "Prediction configuration" }),
    ).toBeInTheDocument();
  });

  it("shows the model name as text in Basic mode", () => {
    mappingMode.value = "basic";
    renderCard();
    expect(screen.queryByRole("button", { name: "Trees" })).toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(lookups.base).toHaveBeenLastCalledWith("trees-base", false);
    expect(lookups.local).toHaveBeenLastCalledWith("trees-base", false);
  });
});

describe("ResultInfoCard setup rows", () => {
  const labelsInOrder = () =>
    screen
      .getAllByText(/^(Feature mapped|Model|Imagery|Model input|Map output)$/)
      .map((label) => label.textContent);

  it("labels the imagery Model input in Advanced mode, below the model, as on Start Mapping", () => {
    renderCard();
    expect(labelsInOrder()).toEqual([
      "Feature mapped",
      "Model",
      "Model input",
      "Map output",
    ]);
  });

  it("labels the imagery Imagery in Basic mode", () => {
    mappingMode.value = "basic";
    renderCard();
    expect(labelsInOrder()).toEqual([
      "Feature mapped",
      "Model",
      "Imagery",
      "Map output",
    ]);
  });

  it("offers Map again only in Advanced mode", () => {
    mappingMode.value = "basic";
    renderCard();
    expect(screen.queryByRole("link", { name: "Map again" })).toBeNull();
  });

  it("links Map again to Start Mapping set up like this request", () => {
    renderCard();
    expect(screen.getByRole("link", { name: "Map again" })).toHaveAttribute(
      "href",
      "/try-fair",
    );
  });
});

describe("ResultInfoCard imagery link", () => {
  it("copies the imagery link from the imagery row in Basic mode", async () => {
    mappingMode.value = "basic";
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    renderCard("https://tiles.example.com/{z}/{x}/{y}");
    fireEvent.click(
      screen.getByRole("button", { name: "Copy link to imagery" }),
    );
    expect(writeText).toHaveBeenCalledWith(
      "https://tiles.example.com/{z}/{x}/{y}",
    );
    await vi.waitFor(() =>
      expect(showSuccessToast).toHaveBeenCalledWith(
        "Copied imagery link to clipboard.",
      ),
    );
  });
});

describe("ResultInfoCard with several model inputs", () => {
  it("lists each input's imagery with its own Copy link", () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    renderCard("https://tiles.example.com/post/{z}/{x}/{y}", {
      pre: "https://tiles.example.com/pre/{z}/{x}/{y}",
      post: "https://tiles.example.com/post/{z}/{x}/{y}",
    });
    expect(screen.getByText("Imagery before the event")).toBeVisible();
    expect(screen.getByText("Imagery after the event")).toBeVisible();
    fireEvent.click(
      screen.getByRole("button", {
        name: "Copy link to imagery before the event",
      }),
    );
    expect(writeText).toHaveBeenCalledWith(
      "https://tiles.example.com/pre/{z}/{x}/{y}",
    );
  });

  it("keeps one row named after the imagery for a single input", () => {
    renderCard("https://tiles.example.com/{z}/{x}/{y}", {
      image: "https://tiles.example.com/{z}/{x}/{y}",
    });
    expect(screen.getByText("Freetown")).toBeVisible();
    expect(
      screen.getAllByRole("button", { name: /^Copy link to/ }),
    ).toHaveLength(1);
  });
});

describe("ResultInfoCard access", () => {
  it("disables Copy link without an imagery link", () => {
    renderCard();
    expect(
      screen.getByRole("button", { name: "Copy link to imagery" }),
    ).toBeDisabled();
  });

  it("keeps a signed-out viewer in Basic mode, even with an Advanced link", () => {
    auth.isAuthenticated = false;
    renderCard();
    expect(screen.queryByRole("button", { name: "Trees" })).toBeNull();
    expect(
      screen.queryByRole("group", { name: "Prediction configuration" }),
    ).toBeNull();
  });
});

describe("ResultInfoCard results", () => {
  const building = (x: number): GeoJSON.Feature => ({
    type: "Feature",
    geometry: { type: "Point", coordinates: [x, x] },
    properties: {},
  });
  const collection = (features: GeoJSON.Feature[]) =>
    ({ type: "FeatureCollection", features }) as GeoJSON.FeatureCollection;

  it("downloads the features marked valid on this map request", () => {
    results.value = collection([building(0), building(1)]);
    const valid = collection([building(1)]);
    render(
      <ResultInfoCard
        imageryName="Freetown"
        imageryLink=""
        featureMapped="Buildings"
        modelName="Buildings"
        modelStacId="trees-base"
        outputType={TryFairMapOutputType.POLYGON}
        onOutputTypeChange={vi.fn()}
        zoom={19}
        params={{ confidence_threshold: 0.5 }}
        showDownloadResult
        predictionId={94}
        feedback={
          {
            validFeatures: valid,
            invalidFeatures: collection([]),
          } as unknown as FeatureFeedbackState
        }
        filter={NO_RESULT_FILTER}
        onFilterChange={vi.fn()}
        mapAgainHref="/try-fair"
      />,
      { wrapper: MemoryRouter },
    );

    expect(screen.getByText("2 features detected")).toBeInTheDocument();
    expect(screen.getByText("Map output")).toBeInTheDocument();
    expect(screen.queryByText(/marked as invalid/)).toBeNull();
    fireEvent.click(
      screen.getByRole("button", {
        name: "Download 1 feature marked as valid",
      }),
    );
    expect(geoJSONDowloader).toHaveBeenCalledWith(valid, "prediction-94-valid");
  });
});

describe("MapRequestResultPage marking", () => {
  it("lets a signed-in user mark a building damage result", () => {
    results.value = { type: "FeatureCollection", features: [] };
    stacItem.value = {
      id: "damage-local",
      properties: {
        "fair:category": "building-damage",
        keywords: [],
        "mlm:input": [],
        "mlm:output": [
          {
            name: "damage",
            variables: ["damage_class"],
            "classification:classes": [
              { name: "destroyed", value: 3, color_hint: "e53935" },
            ],
          },
        ],
        "cube:variables": { damage_class: { values: [3] } },
      },
    };
    prediction.value = {
      id: 134,
      local_model_stac_id: "damage-local",
      user: { osm_id: 8 },
      assets: { geojson: "https://example.com/result.geojson" },
      bbox: [0, 0, 1, 1],
      zoom: 18,
    };
    render(
      <MemoryRouter initialEntries={["/map-requests/134"]}>
        <Routes>
          <Route path="/map-requests/:id" element={<MapRequestResultPage />} />
        </Routes>
      </MemoryRouter>,
    );
    expect(feedbackContexts[feedbackContexts.length - 1]).toMatchObject({
      stacId: "damage-local",
      predictionId: 134,
      classProperty: "damage_class",
    });
    expect(mapProps.canMark).toBe(true);
  });
});

describe("MapRequestResultPage large result", () => {
  it("draws a large result from its tiles, never downloading its GeoJSON", () => {
    results.value = undefined;
    stacItem.value = undefined;
    resultUrls.length = 0;
    prediction.value = {
      id: 99,
      local_model_stac_id: "buildings",
      user: { osm_id: 8 },
      feature_count: 227056,
      assets: {
        geojson: "https://example.com/result.geojson",
        geoparquet: "https://example.com/result.parquet",
        pmtiles: "https://example.com/result.pmtiles",
      },
      bbox: [0, 0, 1, 1],
      zoom: 19,
    };
    render(
      <MemoryRouter initialEntries={["/map-requests/99"]}>
        <Routes>
          <Route path="/map-requests/:id" element={<MapRequestResultPage />} />
        </Routes>
      </MemoryRouter>,
    );
    expect(mapProps.tilesUrl).toBe("https://example.com/result.pmtiles");
    expect(resultUrls.length).toBeGreaterThan(0);
    expect(resultUrls.every((url) => url === undefined)).toBe(true);
    expect(mapProps.canMark).toBe(false);
    expect(screen.queryByText("Map output")).toBeNull();
  });
});

describe("ResultInfoCard filters", () => {
  const damageItem = {
    id: "damage-local",
    properties: {
      "fair:category": "building-damage",
      keywords: [],
      "mlm:input": [],
      "mlm:output": [
        {
          name: "damage",
          variables: ["damage_class", "confidence"],
          "classification:classes": [
            { name: "undamaged", value: 0, color_hint: "43a047" },
            { name: "destroyed", value: 3, color_hint: "e53935" },
          ],
        },
      ],
      "cube:variables": {
        damage_class: { values: [0, 3] },
        confidence: { extent: [0, 1] },
      },
    },
  };

  it("filters by confidence in Advanced mode and leaves classes to the legend", () => {
    stacItem.value = damageItem;
    results.value = { type: "FeatureCollection", features: [] };
    renderCard();
    expect(
      screen.getByRole("group", { name: "Filter results" }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Minimum confidence")).toBeInTheDocument();
    expect(screen.queryAllByRole("checkbox")).toHaveLength(0);
  });

  it("hides the filters in Basic mode", () => {
    mappingMode.value = "basic";
    stacItem.value = damageItem;
    results.value = { type: "FeatureCollection", features: [] };
    renderCard();
    expect(screen.queryByRole("group", { name: "Filter results" })).toBeNull();
  });
});

describe("MapRequestResultPage on phones", () => {
  it("floats Results folded above the details sheet, as on Start Mapping", () => {
    screenSize.isSmallViewport = true;
    results.value = {
      type: "FeatureCollection",
      features: [
        {
          type: "Feature",
          properties: {},
          geometry: { type: "Point", coordinates: [0, 0] },
        },
      ],
    };
    prediction.value = {
      id: 13,
      local_model_stac_id: "buildings",
      user: { osm_id: 7 },
      assets: { geojson: "https://example.com/result.geojson" },
      bbox: [0, 0, 1, 1],
      zoom: 18,
    };
    render(
      <MemoryRouter initialEntries={["/map-requests/13"]}>
        <Routes>
          <Route path="/map-requests/:id" element={<MapRequestResultPage />} />
        </Routes>
      </MemoryRouter>,
    );
    expect(screen.queryByText("1 feature detected")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /^Results/ }));
    expect(screen.getAllByText("1 feature detected")).toHaveLength(1);
  });
});

describe("MapRequestResultPage mode", () => {
  const renderPage = () => {
    results.value = { type: "FeatureCollection", features: [] };
    prediction.value = {
      id: 13,
      local_model_stac_id: "buildings",
      user: { osm_id: 7 },
      assets: { geojson: "https://example.com/result.geojson" },
      bbox: [0, 0, 1, 1],
      zoom: 18,
    };
    return render(
      <MemoryRouter initialEntries={["/map-requests/13"]}>
        <Routes>
          <Route path="/map-requests/:id" element={<MapRequestResultPage />} />
        </Routes>
      </MemoryRouter>,
    );
  };

  it("adds the layer control in Advanced mode", () => {
    renderPage();
    expect(mapProps.showLayers).toBe(true);
  });

  it("leaves the layer control out in Basic mode", () => {
    mappingMode.value = "basic";
    renderPage();
    expect(mapProps.showLayers).toBe(false);
  });

  it("draws every feature in Basic mode, even with a filter set in Advanced", () => {
    stacItem.value = {
      id: "buildings",
      properties: {
        "fair:category": "buildings",
        keywords: [],
        "mlm:input": [],
        "mlm:output": [{ name: "buildings", variables: ["confidence"] }],
        "cube:variables": { confidence: { extent: [0, 1] } },
      },
    };
    const page = renderPage();
    fireEvent.change(screen.getByLabelText("Minimum confidence"), {
      target: { value: "0.6" },
    });
    expect(mapProps.filter).toEqual({
      minimums: { confidence: 0.6 },
      hidden: {},
    });
    mappingMode.value = "basic";
    page.rerender(
      <MemoryRouter initialEntries={["/map-requests/13"]}>
        <Routes>
          <Route path="/map-requests/:id" element={<MapRequestResultPage />} />
        </Routes>
      </MemoryRouter>,
    );
    expect(mapProps.filter).toBe(NO_RESULT_FILTER);
  });
});

describe("ResultInfoCard prediction configuration", () => {
  it("offers a link setting as Copy link, not as its full text", async () => {
    const link = "https://postpass.geofabrik.de/api/interpreter?data=SELECT";
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    render(
      <ResultInfoCard
        imageryName="Freetown"
        imageryLink=""
        featureMapped="Buildings"
        modelName="Trees"
        modelStacId="trees-base"
        outputType={TryFairMapOutputType.POLYGON}
        onOutputTypeChange={vi.fn()}
        zoom={18}
        params={{ confidence_threshold: 0, buildings_geojson_uri: link }}
        showDownloadResult={false}
        predictionId={1}
        feedback={null}
        filter={NO_RESULT_FILTER}
        onFilterChange={vi.fn()}
        mapAgainHref="/try-fair"
      />,
      { wrapper: MemoryRouter },
    );
    expect(screen.getByText("Buildings GeoJSON link")).toBeInTheDocument();
    expect(screen.getByText("Confidence threshold")).toBeInTheDocument();
    expect(screen.queryByText(link)).toBeNull();
    fireEvent.click(screen.getByTitle(link));
    expect(writeText).toHaveBeenCalledWith(link);
  });
});

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TryFairMapOutputType } from "@/enums";
import { NO_RESULT_FILTER } from "@/features/user-profile/components/map-requests/result-filters";
import type { FeatureFeedbackState } from "@/features/feedback";

const mappingMode = vi.hoisted(() => ({ value: "advanced" }));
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
  useAuth: () => ({ isAuthenticated: auth.isAuthenticated }),
}));
vi.mock("@/utils", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/utils")>()),
  showSuccessToast,
}));

vi.mock("@/features/try-fair/hooks/use-try-fair-params", () => ({
  useTryFairParams: () => ({ mappingMode: mappingMode.value }),
}));
vi.mock("@/features/try-fair/hooks/use-base-models", () => ({
  useStacModelItem: () => ({ data: undefined }),
}));
vi.mock(
  "@/features/user-profile/components/map-requests/map-request-result-map",
  () => ({
    MapRequestResultMap: () => null,
    useResultFeatures: () => ({ data: results.value }),
  }),
);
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

const { ResultInfoCard } = await import("@/app/routes/map-request-result");

const renderCard = (imageryLink = "") =>
  render(
    <ResultInfoCard
      imageryName="Freetown"
      imageryLink={imageryLink}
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
    />,
  );

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  mappingMode.value = "advanced";
  auth.isAuthenticated = true;
  results.value = undefined;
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
      />,
    );

    expect(screen.getByText("2 features detected")).toBeInTheDocument();
    expect(screen.queryByText(/marked as invalid/)).toBeNull();
    fireEvent.click(
      screen.getByRole("button", {
        name: "Download 1 feature marked as valid",
      }),
    );
    expect(geoJSONDowloader).toHaveBeenCalledWith(valid, "prediction-94-valid");
  });
});

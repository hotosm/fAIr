import { cleanup, render, renderHook, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TryFairMapOutputType } from "@/enums";
import type { FeatureFeedbackState } from "@/features/feedback";
import {
  MapRequestResultMap,
  useShownResultFeatures,
} from "@/features/user-profile/components/map-requests/map-request-result-map";

vi.mock("@/features/feedback", () => ({
  FeatureFeedbackLayer: ({ enabled }: { enabled: boolean }) => (
    <div data-testid="marking" data-enabled={String(enabled)} />
  ),
}));

const noMarks = {
  verdicts: {},
  selectedIds: [],
  select: () => {},
  addToSelection: () => {},
  toggleVerdict: async () => {},
  markSelected: async () => {},
  isSaving: false,
  validFeatures: { type: "FeatureCollection", features: [] },
  invalidFeatures: { type: "FeatureCollection", features: [] },
} as FeatureFeedbackState;

const PREVIEW_POST = "https://tiles.example.com/post/{z}/{x}/{y}";
const PREVIEW_PRE = "https://tiles.example.com/preview-pre/{z}/{x}/{y}";

const mapInstance = vi.hoisted(() => ({ value: null as unknown }));
vi.mock("@/hooks/use-map-instance", () => ({
  useMapInstance: () => ({
    mapContainerRef: { current: null },
    map: mapInstance.value,
  }),
}));
vi.mock("@/components/map", () => ({
  MapComponent: ({ children }: { children: ReactNode }) => <>{children}</>,
  MapButtons: ({ below }: { below?: ReactNode }) => <>{below}</>,
  ZoomControls: () => null,
}));
vi.mock("@/features/try-fair/components/map/try-fair-layer-control", () => ({
  TryFairLayerControl: () => <div data-testid="layer-control" />,
}));
vi.mock("@/features/try-fair/hooks/use-base-models", () => ({
  useStacModelItem: () => ({
    data: {
      id: "damage",
      properties: {
        "mlm:input": [
          { name: "post", description: "Imagery after the event" },
          {
            name: "pre",
            description: "Imagery before the event",
            "fair:optional": true,
          },
        ],
        "fair:preview": {
          imagery: { url: PREVIEW_POST },
          pre_imagery: { url: PREVIEW_PRE },
        },
      },
    },
    error: null,
  }),
}));
vi.mock(
  "@/features/try-fair/components/map/try-fair-swipe",
  async (importOriginal) => ({
    ...(await importOriginal<
      typeof import("@/features/try-fair/components/map/try-fair-swipe")
    >()),
    TryFairSwipe: ({
      preImageryUrl,
      labels,
    }: {
      preImageryUrl?: string | null;
      labels?: [string, string];
    }) =>
      preImageryUrl ? (
        <div data-testid="swipe" data-labels={labels?.join(",")}>
          {preImageryUrl}
        </div>
      ) : null,
  }),
);
vi.mock(
  "@/features/try-fair/components/map/try-fair-prediction-results",
  () => ({
    TryFairPredictionsLayer: ({
      predictions,
      isFeedbackOpen,
    }: {
      predictions: GeoJSON.FeatureCollection | null;
      isFeedbackOpen?: boolean;
    }) => (
      <div data-testid="layer" data-feedback-open={String(isFeedbackOpen)}>
        {predictions?.features
          .map((feature) => feature.properties?.id)
          .join(",")}
      </div>
    ),
  }),
);

const renderResult = (
  inputImagery?: Record<string, string>,
  canMark = false,
  feedback: FeatureFeedbackState = noMarks,
) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MapRequestResultMap
        geojsonUrl=""
        imageryUrl={PREVIEW_POST}
        outputType={TryFairMapOutputType.POLYGON}
        bounds={null}
        modelStacId="damage"
        inputImagery={inputImagery}
        shownPredictions={null}
        feedback={feedback}
        canMark={canMark}
      />
    </QueryClientProvider>,
  );

describe("MapRequestResultMap swipe", () => {
  afterEach(cleanup);

  it("swipes to the before image the request sent", () => {
    renderResult({
      post: PREVIEW_POST,
      pre: "https://tiles.example.com/sent-pre/{z}/{x}/{y}",
    });
    const swipe = screen.getByTestId("swipe");
    expect(swipe).toHaveTextContent(
      "https://tiles.example.com/sent-pre/{z}/{x}/{y}",
    );
    expect(swipe).toHaveAttribute(
      "data-labels",
      "Imagery before the event,Imagery after the event",
    );
  });

  it("hides the swipe when the request sent only the first input, even on the preview imagery", () => {
    renderResult({ post: PREVIEW_POST });
    expect(screen.queryByTestId("swipe")).toBeNull();
  });
});

describe("MapRequestResultMap marking", () => {
  afterEach(cleanup);

  it.each([true, false])(
    "lets features be marked only when allowed (%s)",
    (canMark) => {
      renderResult(undefined, canMark);
      expect(screen.getByTestId("marking")).toHaveAttribute(
        "data-enabled",
        String(canMark),
      );
    },
  );

  it("hides hover details while features are selected", () => {
    renderResult(undefined, true, { ...noMarks, selectedIds: [3] });
    expect(screen.getByTestId("layer")).toHaveAttribute(
      "data-feedback-open",
      "true",
    );
  });
});

describe("MapRequestResultMap skeleton", () => {
  afterEach(cleanup);

  it("covers loaded features until they are drawn, and nothing when none are shown", () => {
    const url = "https://results.example.com/r.geojson";
    const results: GeoJSON.FeatureCollection = {
      type: "FeatureCollection",
      features: [
        {
          type: "Feature",
          geometry: { type: "Point", coordinates: [0, 0] },
          properties: {},
        },
      ],
    };
    const queryClient = new QueryClient();
    queryClient.setQueryData(["geojson", url], results);
    const resultMap = (shown: GeoJSON.FeatureCollection) => (
      <QueryClientProvider client={queryClient}>
        <MapRequestResultMap
          geojsonUrl={url}
          imageryUrl={PREVIEW_POST}
          outputType={TryFairMapOutputType.POLYGON}
          bounds={null}
          modelStacId="damage"
          shownPredictions={shown}
          feedback={noMarks}
          canMark={false}
        />
      </QueryClientProvider>
    );
    const { rerender } = render(resultMap(results));
    const cover = () => screen.queryByRole("status", { name: "Loading map" });
    expect(cover()).toBeInTheDocument();

    rerender(resultMap({ ...results, features: [] }));
    expect(cover()).toBeNull();
  });
});

describe("useShownResultFeatures", () => {
  it("keeps only the features that pass the filter", () => {
    const queryClient = new QueryClient();
    queryClient.setQueryData(
      ["geojson", "https://results.example.com/r.geojson"],
      {
        type: "FeatureCollection",
        features: [0.2, 0.9].map((confidence, index) => ({
          type: "Feature",
          geometry: { type: "Point", coordinates: [0, 0] },
          properties: { id: `f${index}`, confidence },
        })),
      },
    );
    const { result } = renderHook(
      () =>
        useShownResultFeatures("https://results.example.com/r.geojson", {
          minimums: { confidence: 0.5 },
          hidden: {},
        }),
      {
        wrapper: ({ children }) => (
          <QueryClientProvider client={queryClient}>
            {children}
          </QueryClientProvider>
        ),
      },
    );
    expect(
      result.current?.features.map((feature) => feature.properties?.id),
    ).toEqual(["f1"]);
  });
});

describe("MapRequestResultMap layer control", () => {
  afterEach(() => {
    cleanup();
    mapInstance.value = null;
  });

  it("shows hidden layers again when the layer control goes away", () => {
    const setLayoutProperty = vi.fn();
    mapInstance.value = {
      getLayer: (id: string) => ({ id }),
      setLayoutProperty,
      on: () => ({ unsubscribe: () => {} }),
    };
    const resultMap = (showLayers: boolean) => (
      <QueryClientProvider client={new QueryClient()}>
        <MapRequestResultMap
          geojsonUrl=""
          imageryUrl={PREVIEW_POST}
          outputType={TryFairMapOutputType.POLYGON}
          bounds={null}
          modelStacId="damage"
          shownPredictions={null}
          feedback={noMarks}
          canMark={false}
          showLayers={showLayers}
        />
      </QueryClientProvider>
    );
    const { rerender } = render(resultMap(true));
    expect(screen.getByTestId("layer-control")).toBeInTheDocument();
    expect(setLayoutProperty).not.toHaveBeenCalled();
    rerender(resultMap(false));
    expect(screen.queryByTestId("layer-control")).toBeNull();
    expect(setLayoutProperty).toHaveBeenCalledWith(
      "try-fair-predictions-fill",
      "visibility",
      "visible",
    );
  });
});

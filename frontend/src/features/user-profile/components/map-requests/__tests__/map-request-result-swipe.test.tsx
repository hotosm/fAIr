import { cleanup, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TryFairMapOutputType } from "@/enums";
import { MapRequestResultMap } from "@/features/user-profile/components/map-requests/map-request-result-map";
import { NO_RESULT_FILTER } from "@/features/user-profile/components/map-requests/result-filters";

const PREVIEW_POST = "https://tiles.example.com/post/{z}/{x}/{y}";
const PREVIEW_PRE = "https://tiles.example.com/preview-pre/{z}/{x}/{y}";

vi.mock("@/hooks/use-map-instance", () => ({
  useMapInstance: () => ({ mapContainerRef: { current: null }, map: null }),
}));
vi.mock("@/components/map", () => ({
  MapComponent: ({ children }: { children: ReactNode }) => <>{children}</>,
  ZoomControls: () => null,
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
    }: {
      predictions: GeoJSON.FeatureCollection | null;
    }) => (
      <div data-testid="layer">
        {predictions?.features
          .map((feature) => feature.properties?.id)
          .join(",")}
      </div>
    ),
  }),
);

const renderResult = (inputImagery?: Record<string, string>) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MapRequestResultMap
        geojsonUrl=""
        imageryUrl={PREVIEW_POST}
        outputType={TryFairMapOutputType.POLYGON}
        bounds={null}
        filter={NO_RESULT_FILTER}
        modelStacId="damage"
        inputImagery={inputImagery}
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

describe("MapRequestResultMap filter", () => {
  afterEach(cleanup);

  it("draws only the features that pass the filter", () => {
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
    render(
      <QueryClientProvider client={queryClient}>
        <MapRequestResultMap
          geojsonUrl="https://results.example.com/r.geojson"
          imageryUrl={PREVIEW_POST}
          outputType={TryFairMapOutputType.POLYGON}
          bounds={null}
          filter={{ minimums: { confidence: 0.5 }, hidden: {} }}
          modelStacId="damage"
        />
      </QueryClientProvider>,
    );
    expect(screen.getByTestId("layer")).toHaveTextContent(/^f1$/);
  });
});

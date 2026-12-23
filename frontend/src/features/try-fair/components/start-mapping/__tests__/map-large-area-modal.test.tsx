import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MapLargeAreaModal } from "@/features/try-fair/components/start-mapping/map-large-area-modal";

const aoi = vi.hoisted(() => ({
  selected: null as unknown,
  wholeDisabled: false,
  hasExtent: true,
}));
vi.mock("@/features/try-fair/hooks/use-map-large-area", () => ({
  useMapLargeArea: () => ({
    activeTab: "draw",
    selectedAOI: aoi.selected,
    fileInputRef: { current: null },
    description: "",
    setDescription: vi.fn(),
    handleTabChange: vi.fn(),
    handleFileChange: vi.fn(),
    handleClearArea: vi.fn(),
    handleEnableDrawing: vi.fn(),
    handleSubmit: vi.fn(),
    isWholeAreaDisabled: aoi.wholeDisabled,
    hasImageryExtent: aoi.hasExtent,
    isSubmittingMapLargeArea: false,
  }),
}));
vi.mock("@/components/map", () => ({ MapComponent: () => <div /> }));
vi.mock("@/components/ui/dialog", () => ({
  Dialog: ({ children, label }: { children: ReactNode; label: string }) => (
    <div>
      <h2>{label}</h2>
      {children}
    </div>
  ),
}));

const summary = {
  title: "Vantor WorldView-2",
  subtext: "+ before imagery, OpenStreetMap footprints",
  thumbnails: ["https://tiles.example.org/1.png"],
};

describe("MapLargeAreaModal", () => {
  afterEach(() => {
    cleanup();
    aoi.wholeDisabled = false;
    aoi.hasExtent = true;
  });

  it("shows the sidebar's Model input row and opens Model input with the drawn area", () => {
    aoi.selected = {
      type: "Feature",
      properties: {},
      geometry: {
        type: "Polygon",
        coordinates: [
          [
            [85.1, 27.9],
            [85.2, 27.9],
            [85.2, 28],
            [85.1, 27.9],
          ],
        ],
      },
    };
    const onChangeModelInput = vi.fn();
    render(
      <MapLargeAreaModal
        isOpened
        closeDialog={vi.fn()}
        imageryBounds={null}
        onSubmit={vi.fn()}
        modelInput={summary}
        onChangeModelInput={onChangeModelInput}
      />,
    );

    expect(screen.getByText("Vantor WorldView-2")).toBeInTheDocument();
    expect(
      screen.getByText("+ before imagery, OpenStreetMap footprints"),
    ).toBeInTheDocument();
    expect(screen.getByText("Drawn area")).toBeInTheDocument();
    expect(screen.getByText(/^5\d\.\d+km² of 5,000km²$/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Vantor WorldView-2/ }));
    expect(onChangeModelInput).toHaveBeenCalledWith(aoi.selected);
    expect(screen.queryByText("Change")).not.toBeInTheDocument();
  });

  it("leaves the row out when the page passes no summary", () => {
    aoi.selected = null;
    render(
      <MapLargeAreaModal
        isOpened
        closeDialog={vi.fn()}
        imageryBounds={null}
        onSubmit={vi.fn()}
      />,
    );
    expect(screen.queryByText("Model input")).not.toBeInTheDocument();
  });

  it.each([
    [
      true,
      "The imagery is larger than the 5,000 km² limit. Draw or upload a smaller area.",
    ],
    [
      false,
      "This imagery doesn't say where it covers. Draw or upload the area.",
    ],
  ])(
    "disables Whole imagery and says why (extent known: %s)",
    (hasExtent, reason) => {
      aoi.selected = null;
      aoi.wholeDisabled = true;
      aoi.hasExtent = hasExtent;
      render(
        <MapLargeAreaModal
          isOpened
          closeDialog={vi.fn()}
          imageryBounds={null}
          onSubmit={vi.fn()}
        />,
      );
      expect(
        screen.getByRole("button", { name: /Whole imagery/ }),
      ).toBeDisabled();
      expect(screen.getByText(reason)).toBeInTheDocument();
    },
  );

  it("says where the request runs and where its results go", () => {
    aoi.selected = null;
    render(
      <MapLargeAreaModal
        isOpened
        closeDialog={vi.fn()}
        imageryBounds={null}
        onSubmit={vi.fn()}
      />,
    );
    expect(
      screen.getByRole("heading", { name: "Request larger area" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "fAIr maps the area in the background. Find the results in Map Requests.",
      ),
    ).toBeInTheDocument();
    expect(screen.getByText("Request name")).toBeInTheDocument();
  });
});

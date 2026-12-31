import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ComponentProps, ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MapLargeAreaModal } from "@/features/try-fair/components/start-mapping/map-large-area-modal";

const aoi = vi.hoisted(() => ({
  selected: null as unknown,
  tiles: null as number | null,
  description: "",
  wholeDisabled: false,
  hasExtent: true,
}));
vi.mock("@/features/try-fair/hooks/use-map-large-area", () => ({
  useMapLargeArea: () => ({
    activeTab: "draw",
    selectedAOI: aoi.selected,
    fileInputRef: { current: null },
    description: aoi.description,
    setDescription: vi.fn(),
    handleTabChange: vi.fn(),
    handleFileChange: vi.fn(),
    handleClearArea: vi.fn(),
    handleEnableDrawing: vi.fn(),
    handleSubmit: vi.fn(),
    isWholeAreaDisabled: aoi.wholeDisabled,
    hasImageryExtent: aoi.hasExtent,
    isSubmittingMapLargeArea: false,
    zoom: 19,
    selectedTileCount: aoi.tiles,
    selectedSquareMeters: 55_120_000,
  }),
}));
vi.mock("@/components/map", () => ({ MapComponent: () => <div /> }));
vi.mock("@/components/ui/button", () => ({
  Button: ({ children, onClick, disabled }: ComponentProps<"button">) => (
    <button onClick={onClick} disabled={disabled}>
      {children}
    </button>
  ),
}));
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
    aoi.tiles = null;
    aoi.description = "";
  });

  it("shows the sidebar's Model input row and opens Model input with the drawn area", () => {
    aoi.tiles = 24_402;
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
    expect(
      screen.getByText(
        (_, element) =>
          element?.tagName === "SPAN" &&
          /^55\.12km², 24,402 of 50,000 tiles at zoom 19$/.test(
            element.textContent ?? "",
          ),
      ),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Vantor WorldView-2/ }));
    expect(onChangeModelInput).toHaveBeenCalledWith(aoi.selected);
    expect(screen.queryByText("Change")).not.toBeInTheDocument();
  });

  it.each([
    [50_000, false],
    [50_001, true],
  ])("with %i tiles, disables Send request: %s", (tiles, disabled) => {
    aoi.tiles = tiles;
    aoi.description = "Freetown";
    aoi.selected = {
      type: "Feature",
      properties: {},
      geometry: { type: "Point", coordinates: [0, 0] },
    };
    render(
      <MapLargeAreaModal
        isOpened
        closeDialog={vi.fn()}
        imageryBounds={null}
        onSubmit={vi.fn()}
      />,
    );
    const send = screen.getByRole("button", { name: "Send request" });
    const count = screen.getByText(tiles.toLocaleString());
    if (disabled) {
      expect(send).toBeDisabled();
      expect(count).toHaveClass("text-primary");
    } else {
      expect(send).toBeEnabled();
      expect(count).not.toHaveClass("text-primary");
    }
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
      "The imagery covers more than 50,000 tiles at zoom 19. Draw or upload a smaller area, or lower the resolution.",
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

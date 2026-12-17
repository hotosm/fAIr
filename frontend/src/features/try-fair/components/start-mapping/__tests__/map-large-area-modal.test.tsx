import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MapLargeAreaModal } from "@/features/try-fair/components/start-mapping/map-large-area-modal";

const aoi = vi.hoisted(() => ({
  selected: null as unknown,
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
    isWholeAreaDisabled: false,
    isSubmittingMapLargeArea: false,
  }),
}));
vi.mock("@/components/map", () => ({ MapComponent: () => <div /> }));
vi.mock("@/components/ui/dialog", () => ({
  Dialog: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));

const summary = {
  title: "Vantor WorldView-2",
  subtext: "+ before imagery, OpenStreetMap footprints",
  thumbnails: ["https://tiles.example.org/1.png"],
};

describe("MapLargeAreaModal", () => {
  afterEach(cleanup);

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
});

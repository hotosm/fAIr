import {
  render,
  screen,
  fireEvent,
  waitFor,
  cleanup,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ImageryLocationDialog } from "@/features/try-fair/components/imagery/imagery-location-modal";
import { searchImagery } from "@/features/try-fair/api/hot-imagery";

const flags = vi.hoisted(() => ({ expanded: false }));
vi.mock("@/config/env", () => ({
  ENVS: {
    get EXPANDED_IMAGERY_SELECTOR() {
      return flags.expanded;
    },
  },
}));

vi.mock("@/features/try-fair/api/hot-imagery", () => ({
  searchImagery: vi.fn(),
  getImageryTileJSONUrl: vi.fn(
    () => "https://oam.example.com/WebMercatorQuad/tilejson.json?assets=visual",
  ),
}));

vi.mock("@/components/map", () => ({
  MapComponent: () => <div data-testid="mock-map-component" />,
}));

vi.mock("../oam-imagery-map", () => ({
  OamImageryMap: ({ onCellSelect }: any) => (
    <div data-testid="mock-oam-imagery-map">
      <button
        onClick={() =>
          onCellSelect({
            bbox: [10, 20, 30, 40],
            count: 2,
            geometry: { type: "Polygon", coordinates: [] },
          })
        }
      >
        Select Cell
      </button>
    </div>
  ),
}));

describe.each([false, true])(
  "ImageryLocationDialog (expanded=%s)",
  (expanded) => {
    const mockCloseDialog = vi.fn();
    const mockOnApply = vi.fn();

    beforeEach(() => {
      vi.clearAllMocks();
      flags.expanded = expanded;
    });

    afterEach(() => {
      cleanup();
    });

    it("should not render content when isOpened is false", () => {
      render(
        <ImageryLocationDialog
          isOpened={false}
          closeDialog={mockCloseDialog}
          onApply={mockOnApply}
        />,
      );

      expect(screen.queryByText("Imagery to map")).not.toBeInTheDocument();
    });

    it("should render dialog content and source toggle when isOpened is true", () => {
      render(
        <ImageryLocationDialog
          isOpened={true}
          closeDialog={mockCloseDialog}
          onApply={mockOnApply}
        />,
      );

      expect(
        screen.getByRole("radiogroup", { name: /imagery source/i }),
      ).toBeInTheDocument();
      expect(screen.getByTestId("mock-oam-imagery-map")).toBeInTheDocument();
      expect(Boolean(document.querySelector(".imagery-dialog"))).toBe(expanded);
      expect(Boolean(screen.queryByText("Choose imagery"))).toBe(expanded);
    });

    it("should search imagery when grid cell is selected", async () => {
      const mockItems = [
        {
          id: "item-1",
          bbox: [10, 20, 30, 40],
          geometry: { type: "Polygon", coordinates: [] },
          title: "Cell Image 1",
          provider: "HOT",
          gsd: 0.5,
          acquiredAt: "2024-01-01",
          license: "CC-BY",
          platform: "drone",
          thumbnailUrl: null,
          assetName: "visual",
        },
      ];

      (searchImagery as any).mockResolvedValue(mockItems);

      render(
        <ImageryLocationDialog
          isOpened={true}
          closeDialog={mockCloseDialog}
          onApply={mockOnApply}
        />,
      );

      const selectCellButton = screen.getByText("Select Cell");
      fireEvent.click(selectCellButton);

      await waitFor(() =>
        expect(searchImagery).toHaveBeenCalledWith({
          bbox: [10, 20, 30, 40],
          signal: expect.any(AbortSignal),
        }),
      );

      expect(await screen.findByText("Cell Image 1")).toBeInTheDocument();
    });

    it("should switch to Custom Imagery source when toggled", () => {
      render(
        <ImageryLocationDialog
          isOpened={true}
          closeDialog={mockCloseDialog}
          onApply={mockOnApply}
        />,
      );

      const customRadio = screen.getByText("Custom Imagery");
      fireEvent.click(customRadio);

      expect(screen.getByText("XYZ Tile Server URL")).toBeInTheDocument();
    });

    it("should open OAM directly without a source toggle in Basic mode", () => {
      render(
        <ImageryLocationDialog
          isOpened={true}
          closeDialog={mockCloseDialog}
          onApply={mockOnApply}
          isCustomImageryEnabled={false}
        />,
      );

      expect(screen.queryByText("Custom Imagery")).not.toBeInTheDocument();
      expect(
        screen.queryByRole("radiogroup", { name: /imagery source/i }),
      ).not.toBeInTheDocument();
      expect(
        screen.getByText(/Search OpenAerialMap, preview available imagery/i),
      ).toBeInTheDocument();
      expect(screen.getByTestId("mock-oam-imagery-map")).toBeInTheDocument();
    });

    it("applies the imagery to the model input whose tab is open", async () => {
      (searchImagery as any).mockResolvedValue([
        {
          id: "item-1",
          bbox: [10, 20, 30, 40],
          geometry: { type: "Polygon", coordinates: [] },
          title: "Cell Image 1",
          provider: "HOT",
          gsd: 0.5,
          acquiredAt: "2024-01-01",
          license: "CC-BY",
          platform: "drone",
          thumbnailUrl: null,
          assetName: "visual",
        },
      ]);
      render(
        <ImageryLocationDialog
          isOpened={true}
          closeDialog={mockCloseDialog}
          onApply={mockOnApply}
          inputTabs={[
            {
              name: "post",
              label: "Imagery after the event",
              optional: false,
              chosen: false,
            },
            {
              name: "pre",
              label: "Imagery before the event",
              optional: true,
              chosen: false,
            },
          ]}
        />,
      );

      fireEvent.click(
        screen.getByRole("tab", { name: /Imagery before the event/ }),
      );
      fireEvent.click(screen.getByText("Select Cell"));
      fireEvent.click(await screen.findByText("Cell Image 1"));
      fireEvent.click(screen.getByText(/use this image/i));

      expect(mockOnApply).toHaveBeenCalledWith(
        expect.objectContaining({ tileUrl: expect.any(String) }),
        "pre",
      );
    });

    it("hides the tabs and applies without an input name when inputTabs is unset", async () => {
      (searchImagery as any).mockResolvedValue([
        {
          id: "item-1",
          bbox: [10, 20, 30, 40],
          geometry: { type: "Polygon", coordinates: [] },
          title: "Cell Image 1",
          provider: "HOT",
          gsd: 0.5,
          acquiredAt: "2024-01-01",
          license: "CC-BY",
          platform: "drone",
          thumbnailUrl: null,
          assetName: "visual",
        },
      ]);
      render(
        <ImageryLocationDialog
          isOpened={true}
          closeDialog={mockCloseDialog}
          onApply={mockOnApply}
        />,
      );

      expect(screen.queryByRole("tablist")).not.toBeInTheDocument();
      fireEvent.click(screen.getByText("Select Cell"));
      fireEvent.click(await screen.findByText("Cell Image 1"));
      fireEvent.click(screen.getByText(/use this image/i));

      expect(mockOnApply).toHaveBeenCalledWith(
        expect.objectContaining({ tileUrl: expect.any(String) }),
        undefined,
      );
    });

    it("drops an image picked in one tab when another tab opens", async () => {
      (searchImagery as any).mockResolvedValue([
        {
          id: "item-1",
          bbox: [10, 20, 30, 40],
          geometry: { type: "Polygon", coordinates: [] },
          title: "Cell Image 1",
          provider: "HOT",
          gsd: 0.5,
          acquiredAt: "2024-01-01",
          license: "CC-BY",
          platform: "drone",
          thumbnailUrl: null,
          assetName: "visual",
        },
      ]);
      render(
        <ImageryLocationDialog
          isOpened={true}
          closeDialog={mockCloseDialog}
          onApply={mockOnApply}
          inputTabs={[
            { name: "post", label: "After", optional: false, chosen: false },
            { name: "pre", label: "Before", optional: true, chosen: false },
          ]}
        />,
      );

      fireEvent.click(screen.getByText("Select Cell"));
      fireEvent.click(await screen.findByText("Cell Image 1"));
      fireEvent.click(screen.getByRole("tab", { name: /Before/ }));
      fireEvent.click(screen.getByText(/use this image/i));

      expect(mockOnApply).not.toHaveBeenCalled();
    });

    it("marks an optional input as optional until its imagery is chosen", () => {
      render(
        <ImageryLocationDialog
          isOpened={true}
          closeDialog={mockCloseDialog}
          onApply={mockOnApply}
          inputTabs={[
            { name: "post", label: "After", optional: false, chosen: false },
            { name: "pre", label: "Before", optional: true, chosen: false },
            { name: "mask", label: "Mask", optional: true, chosen: true },
          ]}
        />,
      );

      const tabs = screen.getByRole("tablist", { name: "Imagery input" });
      expect(tabs).toHaveTextContent("Beforeoptional");
      expect(tabs).toHaveTextContent("Maskchosen");
      expect(screen.getByRole("tab", { name: "After" })).toBeInTheDocument();
    });

    it("reopens on the tab whose image is still picked", async () => {
      (searchImagery as any).mockResolvedValue([
        {
          id: "item-1",
          bbox: [10, 20, 30, 40],
          geometry: { type: "Polygon", coordinates: [] },
          title: "Cell Image 1",
          provider: "HOT",
          gsd: 0.5,
          acquiredAt: "2024-01-01",
          license: "CC-BY",
          platform: "drone",
          thumbnailUrl: null,
          assetName: "visual",
        },
      ]);
      const tabs = [
        { name: "post", label: "After", optional: false, chosen: false },
        { name: "pre", label: "Before", optional: true, chosen: false },
      ];
      const dialog = (isOpened: boolean) => (
        <ImageryLocationDialog
          isOpened={isOpened}
          closeDialog={mockCloseDialog}
          onApply={mockOnApply}
          inputTabs={tabs}
        />
      );
      const { rerender } = render(dialog(true));

      fireEvent.click(screen.getByRole("tab", { name: /Before/ }));
      fireEvent.click(screen.getByText("Select Cell"));
      fireEvent.click(await screen.findByText("Cell Image 1"));
      rerender(dialog(false));
      rerender(dialog(true));
      fireEvent.click(screen.getByText(/use this image/i));

      expect(mockOnApply).toHaveBeenLastCalledWith(
        expect.objectContaining({ tileUrl: expect.any(String) }),
        "pre",
      );
    });

    it("should return to the model picker when opened from it", () => {
      const onBackToModelPicker = vi.fn();

      render(
        <ImageryLocationDialog
          isOpened={true}
          closeDialog={mockCloseDialog}
          onApply={mockOnApply}
          onBackToModelPicker={onBackToModelPicker}
        />,
      );

      fireEvent.click(screen.getByRole("button", { name: "Back" }));

      expect(onBackToModelPicker).toHaveBeenCalledOnce();
    });
  },
);

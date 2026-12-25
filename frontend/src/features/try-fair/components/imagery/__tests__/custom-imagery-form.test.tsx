import {
  act,
  render,
  screen,
  fireEvent,
  cleanup,
} from "@testing-library/react";
import { useMapInstance } from "@/hooks/use-map-instance";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CustomImageryForm } from "@/features/try-fair/components/imagery/custom-imagery-form";
import { TileServiceType } from "@/enums";

vi.mock("@/hooks/use-map-instance", () => ({
  useMapInstance: vi.fn(() => ({
    mapContainerRef: { current: null },
    map: {
      fitBounds: vi.fn(),
      getBounds: vi.fn(() => ({
        getWest: () => 10,
        getSouth: () => 20,
        getEast: () => 30,
        getNorth: () => 40,
      })),
      getSource: vi.fn(() => null),
      getStyle: vi.fn(() => ({ layers: [] })),
      isStyleLoaded: vi.fn(() => true),
      getLayer: vi.fn(() => null),
      addSource: vi.fn(),
      removeSource: vi.fn(),
      addLayer: vi.fn(),
      removeLayer: vi.fn(),
      setLayoutProperty: vi.fn(),
      on: vi.fn(),
      off: vi.fn(),
    },
  })),
}));

vi.mock("@/components/shared/form/xyz-tile-server-input", () => ({
  XYZTileServerInput: ({
    tileServerURL,
    setTileServerURL,
  }: {
    tileServerURL: string;
    setTileServerURL: (url: string) => void;
  }) => (
    <div data-testid="xyz-input">
      <input
        type="text"
        value={tileServerURL}
        onChange={(e) => setTileServerURL(e.target.value)}
        placeholder="Enter URL"
      />
    </div>
  ),
}));

vi.mock("@/features/try-fair/components/imagery/location-search", () => ({
  LocationSearch: ({
    onPick,
  }: {
    onPick: (result: { bbox: number[] }) => void;
  }) => (
    <div>
      <input placeholder="Search for a place or drop your area file" />
      <button type="button" onClick={() => onPick({ bbox: [1, 2, 3, 4] })}>
        Pick place
      </button>
    </div>
  ),
}));

describe("CustomImageryForm", () => {
  const mockOnChange = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  it("should render empty state when URL is empty", () => {
    render(<CustomImageryForm applied={null} onChange={mockOnChange} />);

    expect(screen.getByText("No Imagery to preview")).toBeInTheDocument();
    expect(
      screen.getByText(
        "Once all fields are populated correctly, the imagery will be displayed here",
      ),
    ).toBeInTheDocument();
  });

  it("should render applied initial values if provided", () => {
    render(
      <CustomImageryForm
        applied={{
          tileUrl: "https://example.com/tiles/{z}/{x}/{y}.png",
          tileServiceType: TileServiceType.XYZ,
          bounds: [10, 20, 30, 40],
        }}
        onChange={mockOnChange}
      />,
    );

    const input = screen.getByPlaceholderText("Enter URL");
    expect(input).toHaveValue("https://example.com/tiles/{z}/{x}/{y}.png");
  });

  it("reports a valid XYZ URL with the preview's bounds, and nothing for an invalid one", () => {
    render(<CustomImageryForm applied={null} onChange={mockOnChange} />);

    const input = screen.getByPlaceholderText("Enter URL");
    fireEvent.change(input, {
      target: { value: "https://example.com/tiles/{z}/{x}/{y}.png" },
    });

    expect(mockOnChange).toHaveBeenLastCalledWith({
      tileUrl: "https://example.com/tiles/{z}/{x}/{y}.png",
      tileServiceType: TileServiceType.XYZ,
      bounds: [10, 20, 30, 40],
      area: null,
    });

    const { map } = vi.mocked(useMapInstance).mock.results.slice(-1)[0].value;
    vi.mocked(map.getBounds).mockReturnValue({
      getWest: () => 1,
      getSouth: () => 2,
      getEast: () => 3,
      getNorth: () => 4,
    });
    const [, onMoveEnd] = vi
      .mocked(map.on)
      .mock.calls.findLast(([event]: [string]) => event === "moveend");
    act(() => onMoveEnd());
    expect(mockOnChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ bounds: [1, 2, 3, 4] }),
    );

    fireEvent.change(input, { target: { value: "not a url" } });
    expect(mockOnChange).toHaveBeenLastCalledWith(null);
  });

  it("reports TMS imagery without bounds", () => {
    render(
      <CustomImageryForm
        applied={{
          tileUrl: "https://example.com/tiles/{z}/{x}/{-y}.png",
          tileServiceType: TileServiceType.TMS,
          bounds: null,
        }}
        onChange={mockOnChange}
      />,
    );

    expect(mockOnChange).toHaveBeenLastCalledWith({
      tileUrl: "https://example.com/tiles/{z}/{x}/{-y}.png",
      tileServiceType: TileServiceType.TMS,
      bounds: null,
      area: null,
    });
  });

  it("reports TMS imagery where the user searched a place", () => {
    render(
      <CustomImageryForm
        applied={{
          tileUrl: "https://example.com/tiles/{z}/{x}/{-y}.png",
          tileServiceType: TileServiceType.TMS,
          bounds: null,
        }}
        onChange={mockOnChange}
      />,
    );

    fireEvent.click(screen.getAllByText("Pick place")[0]);

    expect(mockOnChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ bounds: [10, 20, 30, 40] }),
    );
  });

  it("frames a dropped area file and reports it as the imagery's area", async () => {
    render(
      <CustomImageryForm
        applied={{
          tileUrl: "https://example.com/tiles/{z}/{x}/{y}.png",
          tileServiceType: TileServiceType.XYZ,
          bounds: null,
        }}
        onChange={mockOnChange}
      />,
    );
    const area = {
      type: "Feature",
      properties: {},
      geometry: {
        type: "Polygon",
        coordinates: [
          [
            [73.3, 16.99],
            [73.32, 16.99],
            [73.32, 17.0],
            [73.3, 16.99],
          ],
        ],
      },
    };
    // jsdom's File has no text(); browsers do.
    const file = Object.assign(new File([], "ratnagiri.geojson"), {
      text: async () => JSON.stringify(area),
    });
    await act(async () => {
      fireEvent.drop(
        screen.getByPlaceholderText(
          "Search for a place or drop your area file",
        ),
        { dataTransfer: { files: [file] } },
      );
    });

    // The mocked hook returns a new map on each render.
    const fits = vi
      .mocked(useMapInstance)
      .mock.results.flatMap(({ value }) => value.map.fitBounds.mock.calls);
    expect(fits).toContainEqual([[73.3, 16.99, 73.32, 17], { padding: 40 }]);
    expect(mockOnChange).toHaveBeenLastCalledWith(
      expect.objectContaining({
        bounds: [73.3, 16.99, 73.32, 17],
        area: expect.objectContaining({ fileName: "ratnagiri.geojson" }),
      }),
    );
  });
});

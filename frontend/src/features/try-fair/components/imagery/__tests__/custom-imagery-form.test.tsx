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
      getStyle: vi.fn(() => ({})),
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

    const input = screen.getByRole("textbox");
    expect(input).toHaveValue("https://example.com/tiles/{z}/{x}/{y}.png");
  });

  it("reports a valid XYZ URL with the preview's bounds, and nothing for an invalid one", () => {
    render(<CustomImageryForm applied={null} onChange={mockOnChange} />);

    const input = screen.getByRole("textbox");
    fireEvent.change(input, {
      target: { value: "https://example.com/tiles/{z}/{x}/{y}.png" },
    });

    expect(mockOnChange).toHaveBeenLastCalledWith({
      tileUrl: "https://example.com/tiles/{z}/{x}/{y}.png",
      tileServiceType: TileServiceType.XYZ,
      bounds: [10, 20, 30, 40],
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
    });
  });
});

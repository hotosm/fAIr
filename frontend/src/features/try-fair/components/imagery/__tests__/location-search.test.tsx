import {
  render,
  screen,
  fireEvent,
  cleanup,
  act,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LocationSearch } from "@/features/try-fair/components/imagery/location-search";
import {
  geocodeSuggestions,
  searchImageryByTitle,
  type GeocodeResult,
  type OAMImageryItem,
} from "@/features/try-fair/api/hot-imagery";
import { showErrorToast } from "@/utils";

vi.mock("@/utils", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/utils")>()),
  showErrorToast: vi.fn(),
}));

vi.mock("@/features/try-fair/api/hot-imagery", () => ({
  geocodeSuggestions: vi.fn(),
  searchImageryByTitle: vi.fn(),
  IMAGERY_COLLECTIONS: { "vantor-opendata": "Vantor" },
}));

describe("LocationSearch", () => {
  const mockOnPick = vi.fn();
  const mockOnClear = vi.fn();
  const mockOnPickImagery = vi.fn();
  const mockOnQueryChange = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(searchImageryByTitle).mockResolvedValue([]);
    vi.useFakeTimers();
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it("should render search input and placeholder", () => {
    render(
      <LocationSearch
        onPick={mockOnPick}
        onPickImagery={mockOnPickImagery}
        onClear={mockOnClear}
        onQueryChange={mockOnQueryChange}
      />,
    );

    expect(
      screen.getByPlaceholderText("Search for a place or imagery name"),
    ).toBeInTheDocument();
  });

  it("should fetch geocode suggestions after debounced query input", async () => {
    const mockSuggestions: GeocodeResult[] = [
      {
        displayName: "Nairobi, Kenya",
        bbox: [36.7, -1.3, 37.1, -0.9],
        center: [36.82, -1.28],
      },
    ];

    vi.mocked(geocodeSuggestions).mockResolvedValue(mockSuggestions);

    render(
      <LocationSearch
        onPick={mockOnPick}
        onPickImagery={mockOnPickImagery}
        onClear={mockOnClear}
        onQueryChange={mockOnQueryChange}
      />,
    );

    const input = screen.getByPlaceholderText(
      "Search for a place or imagery name",
    );
    fireEvent.change(input, { target: { value: "Nairobi" } });

    await act(async () => {
      vi.advanceTimersByTime(400);
    });

    expect(geocodeSuggestions).toHaveBeenCalledWith(
      "Nairobi",
      5,
      expect.any(AbortSignal),
    );
    expect(screen.getByText("Nairobi, Kenya")).toBeInTheDocument();
  });

  it("suggests places only when no imagery handler is given", async () => {
    vi.mocked(geocodeSuggestions).mockResolvedValue([]);
    render(
      <LocationSearch
        onPick={mockOnPick}
        onClear={mockOnClear}
        onQueryChange={mockOnQueryChange}
      />,
    );
    fireEvent.change(
      screen.getByPlaceholderText("Search for a place or drop your area file"),
      { target: { value: "Ratnagiri" } },
    );
    await act(async () => {
      vi.advanceTimersByTime(400);
    });
    expect(geocodeSuggestions).toHaveBeenCalled();
    expect(searchImageryByTitle).not.toHaveBeenCalled();
  });

  it("keeps place suggestions and says so when the imagery search fails", async () => {
    vi.mocked(geocodeSuggestions).mockResolvedValue([
      {
        displayName: "Nairobi, Kenya",
        bbox: [36.7, -1.3, 37.1, -0.9],
        center: [36.82, -1.28],
      },
    ]);
    const failure = new Error("STAC down");
    vi.mocked(searchImageryByTitle).mockRejectedValue(failure);

    render(
      <LocationSearch
        onPick={mockOnPick}
        onPickImagery={mockOnPickImagery}
        onClear={mockOnClear}
        onQueryChange={mockOnQueryChange}
      />,
    );
    fireEvent.change(
      screen.getByPlaceholderText("Search for a place or imagery name"),
      { target: { value: "Nairobi" } },
    );
    await act(async () => {
      vi.advanceTimersByTime(400);
    });

    expect(screen.getByText("Nairobi, Kenya")).toBeInTheDocument();
    expect(showErrorToast).toHaveBeenCalledWith(
      failure,
      "Couldn't search imagery.",
    );
    expect(showErrorToast).toHaveBeenCalledTimes(1);
  });

  it("should select suggestion on click and fire onPick", async () => {
    const mockSuggestions: GeocodeResult[] = [
      {
        displayName: "Nairobi, Kenya",
        bbox: [36.7, -1.3, 37.1, -0.9],
        center: [36.82, -1.28],
      },
    ];

    vi.mocked(geocodeSuggestions).mockResolvedValue(mockSuggestions);

    render(
      <LocationSearch
        onPick={mockOnPick}
        onPickImagery={mockOnPickImagery}
        onClear={mockOnClear}
        onQueryChange={mockOnQueryChange}
      />,
    );

    const input = screen.getByPlaceholderText(
      "Search for a place or imagery name",
    );
    fireEvent.change(input, { target: { value: "Nairobi" } });

    await act(async () => {
      vi.advanceTimersByTime(400);
    });

    const suggestion = screen.getByText("Nairobi, Kenya");
    fireEvent.click(suggestion);

    expect(mockOnQueryChange).toHaveBeenCalledWith("Nairobi");
    expect(mockOnPick).toHaveBeenCalledWith(mockSuggestions[0]);
    expect(input).toHaveValue("");
    expect(mockOnQueryChange).toHaveBeenLastCalledWith("");
  });

  it("should clear search and fire onClear when clear button is clicked", () => {
    render(
      <LocationSearch
        onPick={mockOnPick}
        onPickImagery={mockOnPickImagery}
        onClear={mockOnClear}
        onQueryChange={mockOnQueryChange}
      />,
    );

    const input = screen.getByPlaceholderText(
      "Search for a place or imagery name",
    );
    fireEvent.change(input, { target: { value: "Nairobi" } });

    const clearButton = screen.getByText("clear");
    fireEvent.click(clearButton);

    expect(input).toHaveValue("");
    expect(mockOnQueryChange).toHaveBeenLastCalledWith("");
    expect(mockOnClear).toHaveBeenCalled();
    expect(
      screen.queryByRole("button", { name: "Close location search" }),
    ).not.toBeInTheDocument();
  });

  it("closes the suggestions on a tap outside the box", async () => {
    vi.mocked(geocodeSuggestions).mockResolvedValue([
      {
        displayName: "Melamchi, Nepal",
        bbox: [85, 27, 86, 28],
        center: [85.5, 27.5],
      },
    ]);
    render(
      <>
        <p>image list</p>
        <LocationSearch
          onPick={mockOnPick}
          onPickImagery={mockOnPickImagery}
          onClear={mockOnClear}
          onQueryChange={mockOnQueryChange}
        />
      </>,
    );
    fireEvent.change(
      screen.getByPlaceholderText("Search for a place or imagery name"),
      { target: { value: "Melamchi" } },
    );
    await act(async () => {
      vi.advanceTimersByTime(400);
    });
    fireEvent.mouseDown(screen.getByText("Melamchi, Nepal"));
    expect(screen.getByText("Melamchi, Nepal")).toBeInTheDocument();

    fireEvent.mouseDown(screen.getByText("image list"));
    expect(screen.queryByText("Melamchi, Nepal")).toBeNull();
  });

  it("lists imagery whose name matches, with its collection, and picks it", async () => {
    const vantorItem: OAMImageryItem = {
      id: "B030001100EF5210",
      collection: "vantor-opendata",
      title: "Nepal-Flooding-Aug-2026 - [POST] Vantor WV02 Image",
      bbox: [85, 27, 86, 28],
      geometry: { type: "Polygon", coordinates: [] },
      provider: "Vantor",
      gsd: 0.36,
      acquiredAt: "2026-09-18",
      license: "CC-BY-NC",
      platform: "satellite",
      thumbnailUrl: null,
      assetName: "visual",
    };
    vi.mocked(geocodeSuggestions).mockResolvedValue([]);
    vi.mocked(searchImageryByTitle).mockResolvedValue([vantorItem]);

    render(
      <LocationSearch
        onPick={mockOnPick}
        onPickImagery={mockOnPickImagery}
        onClear={mockOnClear}
        onQueryChange={mockOnQueryChange}
      />,
    );
    fireEvent.change(
      screen.getByPlaceholderText("Search for a place or imagery name"),
      { target: { value: "nepal flooding" } },
    );
    await act(async () => {
      vi.advanceTimersByTime(400);
    });

    expect(searchImageryByTitle).toHaveBeenCalledWith(
      "nepal flooding",
      5,
      expect.any(AbortSignal),
    );
    expect(screen.getByText("Vantor")).toBeInTheDocument();
    fireEvent.click(screen.getByText(vantorItem.title));
    expect(mockOnPickImagery).toHaveBeenCalledWith(vantorItem);
    expect(mockOnPick).not.toHaveBeenCalled();
    expect(
      screen.getByPlaceholderText("Search for a place or imagery name"),
    ).toHaveValue("");
    expect(mockOnQueryChange).toHaveBeenLastCalledWith("");
  });
});

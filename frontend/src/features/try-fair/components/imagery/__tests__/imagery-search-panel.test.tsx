import {
  render,
  screen,
  fireEvent,
  cleanup,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ChangeEvent, ComponentProps, ReactNode } from "react";

// jsdom has no layout, so framer-motion's (shared layout) animations never
// finish here: render motion elements as plain ones.
vi.mock("framer-motion", () => {
  const motionKeys = ["layoutId", "initial", "animate", "exit", "transition"];
  const strip = <P extends object>(props: P) =>
    Object.fromEntries(
      Object.entries(props).filter(([key]) => !motionKeys.includes(key)),
    ) as P;
  return {
    AnimatePresence: ({ children }: { children: ReactNode }) => children,
    motion: {
      div: (props: ComponentProps<"div">) => <div {...strip(props)} />,
      img: (props: ComponentProps<"img">) => <img {...strip(props)} />,
    },
  };
});
// Shoelace inputs don't fire their events in jsdom; plain ones stand in.
vi.mock("@/components/ui/form", () => ({
  Select: ({
    placeholder,
    options = [],
    handleChange,
  }: {
    placeholder?: string;
    options?: { name: string; value: string }[];
    handleChange?: (value: string) => void;
  }) => (
    <select
      aria-label={placeholder}
      onChange={(event) => handleChange?.(event.target.value)}
    >
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.name}
        </option>
      ))}
    </select>
  ),
  Switch: ({
    checked,
    handleSwitchChange,
    children,
  }: {
    checked: boolean;
    handleSwitchChange: (event: ChangeEvent<HTMLInputElement>) => void;
    children?: ReactNode;
  }) => (
    <label>
      <input
        type="checkbox"
        role="switch"
        checked={checked}
        onChange={handleSwitchChange}
      />
      {children}
    </label>
  ),
}));
import { OAMImageryPanel } from "@/features/try-fair/components/imagery/imagery-search-panel";
import { OAMImageryItem } from "@/features/try-fair/api/hot-imagery";

describe("OAMImageryPanel", () => {
  const mockImages: OAMImageryItem[] = [
    {
      id: "img-1",
      bbox: [10, 20, 30, 40],
      geometry: { type: "Polygon", coordinates: [] },
      title: "Nairobi High Res",
      provider: "HOT Kenya",
      gsd: 0.25, // 25 cm
      acquiredAt: "2024-06-15T00:00:00Z",
      license: "CC-BY",
      platform: "uav",
      thumbnailUrl: "https://example.com/thumb1.png",
      assetName: "visual",
      collection: "openaerialmap",
    },
    {
      id: "img-2",
      bbox: [0, 0, 5, 5],
      geometry: { type: "Polygon", coordinates: [] },
      title: "Mombasa Survey",
      provider: "Red Cross",
      gsd: 1.5, // 1.5 m
      acquiredAt: null,
      license: null,
      platform: null,
      thumbnailUrl: null, // No preview
      assetName: "visual",
      collection: "openaerialmap",
    },
  ];

  const defaultProps = {
    cellSelected: true,
    images: mockImages,
    loading: false,
    selectedItem: null,
    onSelect: vi.fn(),
    onClose: vi.fn(),
    nameFilter: "",
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  it("should render nothing when cellSelected is false", () => {
    const { container } = render(
      <OAMImageryPanel {...defaultProps} cellSelected={false} />,
    );
    expect(container.firstChild).toBeNull();
  });

  it("should show loading state when loading is true", () => {
    render(<OAMImageryPanel {...defaultProps} loading={true} images={[]} />);
    expect(screen.getByText("Loading images…")).toBeInTheDocument();
  });

  it("should render images list with formatted GSD and date", () => {
    render(<OAMImageryPanel {...defaultProps} />);

    expect(screen.getByText("2 images in this area")).toBeInTheDocument();
    expect(screen.getByText("Nairobi High Res")).toBeInTheDocument();
    expect(screen.getByText("Mombasa Survey")).toBeInTheDocument();
    expect(
      screen.getByText("25 cm · HOT Kenya · OpenAerialMap"),
    ).toBeInTheDocument();

    // GSD formatting: 0.25m -> 25 cm, 1.5m -> 1.5 m
    expect(screen.getByText(/25 cm/)).toBeInTheDocument();
    expect(screen.getByText(/1\.5 m/)).toBeInTheDocument();

    // Thumbnail vs No preview fallback
    expect(screen.getByAltText("Nairobi High Res")).toBeInTheDocument();
    expect(screen.getByText("No preview")).toBeInTheDocument();
  });

  it("marks only the selected image as Selected", () => {
    render(<OAMImageryPanel {...defaultProps} selectedItem={mockImages[0]} />);
    expect(screen.getAllByText("Selected")).toHaveLength(1);
    expect(
      within(screen.getByRole("button", { pressed: true })).getByText(
        "Selected",
      ),
    ).toBeInTheDocument();
  });

  it("should render empty state when no images are present in area", () => {
    render(<OAMImageryPanel {...defaultProps} images={[]} />);
    expect(
      screen.getByText("No imagery available in this area."),
    ).toBeInTheDocument();
  });

  it("filters the list by the search text and says so when nothing matches", () => {
    const { rerender } = render(
      <OAMImageryPanel {...defaultProps} nameFilter="red cross" />,
    );
    expect(screen.getByText("1 image in this area")).toBeInTheDocument();
    expect(screen.queryByPlaceholderText("Search by name")).toBeNull();

    rerender(<OAMImageryPanel {...defaultProps} nameFilter="no such scene" />);
    expect(
      screen.getByText("No imagery matches the selected filters."),
    ).toBeInTheDocument();
  });

  it("should trigger onClose when close button is clicked", () => {
    const handleClose = vi.fn();
    render(<OAMImageryPanel {...defaultProps} onClose={handleClose} />);

    const closeButton = screen.getAllByRole("button", { name: /close/i })[0];
    fireEvent.click(closeButton);

    expect(handleClose).toHaveBeenCalled();
  });

  it("collapses results for a preview and expands them for a new area", () => {
    const { rerender } = render(<OAMImageryPanel expanded {...defaultProps} />);
    fireEvent.click(screen.getByRole("button", { name: /^Nairobi High Res/ }));
    expect(defaultProps.onSelect).toHaveBeenCalledWith(mockImages[0]);
    expect(
      screen.getByRole("button", { name: "Expand imagery results" }),
    ).toHaveAttribute("aria-expanded", "false");

    fireEvent.click(
      screen.getByRole("button", { name: "Expand imagery results" }),
    );
    expect(
      screen.getByRole("button", { name: "Collapse imagery results" }),
    ).toHaveAttribute("aria-expanded", "true");

    fireEvent.click(
      screen.getByRole("button", { name: "Collapse imagery results" }),
    );
    rerender(
      <OAMImageryPanel expanded {...defaultProps} images={[mockImages[1]]} />,
    );
    expect(
      screen.getByRole("button", { name: "Collapse imagery results" }),
    ).toHaveAttribute("aria-expanded", "true");
  });
  it("opens a large preview from the expand button, without selecting", async () => {
    render(<OAMImageryPanel {...defaultProps} />);
    // Only images with a preview can be expanded.
    expect(
      screen.queryByRole("button", { name: "Expand image Mombasa Survey" }),
    ).not.toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", { name: "Expand image Nairobi High Res" }),
    );
    expect(defaultProps.onSelect).not.toHaveBeenCalled();
    const preview = screen.getByRole("dialog", { name: "Nairobi High Res" });
    expect(
      within(preview).getByAltText("Nairobi High Res"),
    ).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", { name: "Close image preview" }),
    );
    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", { name: "Nairobi High Res" }),
      ).not.toBeInTheDocument(),
    );
  });

  describe("disaster imagery", () => {
    const post: OAMImageryItem = {
      ...mockImages[0],
      id: "B030",
      collection: "vantor-opendata",
      title: "Nepal-Flooding-Aug-2026 - [POST] Vantor WV02 Image B030",
      phase: "post",
    };

    it("shows the phase as a badge and leaves it out of the name", () => {
      render(<OAMImageryPanel {...defaultProps} images={[post]} />);
      expect(
        screen.getByRole("button", {
          name: /^post Nepal-Flooding/,
          pressed: false,
        }),
      ).toHaveTextContent(
        "postNepal-Flooding-Aug-2026 - Vantor WV02 Image B030",
      );
    });

    it("finds images by their id", () => {
      render(<OAMImageryPanel {...defaultProps} nameFilter="IMG-2" />);
      expect(screen.getByText("1 image in this area")).toBeInTheDocument();
      expect(screen.getByText("Mombasa Survey")).toBeInTheDocument();
    });

    it("tells Maxar scenes apart by time and catalog id", () => {
      const maxar = {
        ...mockImages[0],
        id: "18-033113202322-10400100AF9F8800",
        collection: "maxar-opendata",
        title: "Hurricane Melissa October 2025 - MXRA-Z18-033113202322",
        acquiredAt: "2025-11-02T15:46:40Z",
        catalogId: "10400100AF9F8800",
      };
      render(<OAMImageryPanel {...defaultProps} images={[maxar]} />);
      expect(screen.getByText("2025-11-02 15:46:40 UTC")).toBeInTheDocument();
      expect(screen.getByText("25 cm · HOT Kenya · Maxar")).toBeInTheDocument();
      expect(screen.getByText("10400100AF9F8800")).toBeInTheDocument();
      expect(screen.getByTitle(maxar.title)).toBeInTheDocument();
    });

    it("shows No preview, without the expand button, when the preview fails to load", () => {
      render(<OAMImageryPanel {...defaultProps} images={[mockImages[0]]} />);
      fireEvent.error(screen.getByAltText("Nairobi High Res"));
      expect(screen.getByText("No preview")).toBeInTheDocument();
      expect(screen.queryByAltText("Nairobi High Res")).toBeNull();
      expect(
        screen.queryByRole("button", { name: "Expand image Nairobi High Res" }),
      ).toBeNull();
    });

    it("filters the list by provider", () => {
      render(
        <OAMImageryPanel {...defaultProps} images={[post, ...mockImages]} />,
      );
      fireEvent.change(screen.getByLabelText("Filter by provider"), {
        target: { value: "vantor-opendata" },
      });
      expect(screen.getByText("1 image in this area")).toBeInTheDocument();
      expect(screen.queryByText("Mombasa Survey")).toBeNull();
    });

    it("finds NOAA images by their event name", () => {
      const noaa = {
        ...mockImages[0],
        id: "N1",
        collection: "noaa-emergency-response",
        title: "Untitled Image",
        event: "Nashville Tornado",
      };
      render(
        <OAMImageryPanel
          {...defaultProps}
          images={[noaa, ...mockImages]}
          nameFilter="nashville"
        />,
      );
      expect(screen.getByText("1 image in this area")).toBeInTheDocument();
    });
  });
});

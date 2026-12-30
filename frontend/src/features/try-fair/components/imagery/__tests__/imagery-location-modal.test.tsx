import type { ChangeEvent, ComponentProps, ReactNode } from "react";
import {
  render as renderOnly,
  screen,
  fireEvent,
  waitFor,
  cleanup,
  renderHook,
  act,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ImageryLocationDialog,
  ImagerySource,
} from "@/features/try-fair/components/imagery/imagery-location-modal";
import type { ImagerySelection } from "@/features/try-fair/types/imagery-types";
import { TileServiceType } from "@/enums";
import { showErrorToast } from "@/utils";
import { useRecentImageries } from "@/features/try-fair/hooks/use-recent-imageries";
import {
  searchImagery,
  getImageryEvents,
  searchImageryByEvent,
  type OAMImageryItem,
} from "@/features/try-fair/api/hot-imagery";

// The dialog reads the event list with react-query.
const render = (ui: ReactNode) =>
  renderOnly(ui, {
    wrapper: ({ children }) => (
      <QueryClientProvider
        client={
          new QueryClient({ defaultOptions: { queries: { retry: false } } })
        }
      >
        {children}
      </QueryClientProvider>
    ),
  });

vi.mock("@/utils", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/utils")>()),
  showErrorToast: vi.fn(),
}));

const nepalEvent = vi.hoisted(() => ({
  title: "Nepal-Flooding-Aug-2026",
  url: "https://vantor.example/events/Nepal-Flooding-Aug-2026/collection.json",
  collection: "vantor-opendata",
}));

const flags = vi.hoisted(() => ({ expanded: false }));
vi.mock("@/config/env", () => ({
  ENVS: {
    get EXPANDED_IMAGERY_SELECTOR() {
      return flags.expanded;
    },
  },
}));

vi.mock("@/features/try-fair/api/hot-imagery", async (importOriginal) => ({
  ...(await importOriginal<
    typeof import("@/features/try-fair/api/hot-imagery")
  >()),
  IMAGERY_COLLECTIONS: { openaerialmap: "OpenAerialMap" },
  searchImagery: vi.fn(),
  getImageryEvents: vi.fn(async () => [nepalEvent]),
  searchImageryByEvent: vi.fn(),
  getImageryTileJSONUrl: vi.fn(
    () => "https://oam.example.com/WebMercatorQuad/tilejson.json?assets=visual",
  ),
}));

vi.mock("@/features/try-fair/api/model-input-sources", () => ({
  uploadGeoJSONInput: vi.fn(),
}));

vi.mock("@/components/ui/form", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/components/ui/form")>()),
  Input: ({
    value,
    handleInput,
    placeholder,
    label,
  }: {
    value: string;
    handleInput: (event: ChangeEvent<HTMLInputElement>) => void;
    placeholder?: string;
    label?: string;
  }) => (
    <label>
      {label}
      <input value={value} onChange={handleInput} placeholder={placeholder} />
    </label>
  ),
  Select: ({
    placeholder,
    options,
    defaultValue,
    handleChange,
  }: {
    placeholder?: string;
    options: { name: string; value: string }[];
    defaultValue: string;
    handleChange: (value: string) => void;
  }) => (
    <select
      aria-label={placeholder}
      value={defaultValue}
      onChange={(event) => handleChange(event.target.value)}
    >
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.name}
        </option>
      ))}
    </select>
  ),
}));
vi.mock("@/components/ui/button", () => ({
  Button: ({ children, onClick, disabled }: ComponentProps<"button">) => (
    <button onClick={onClick} disabled={disabled}>
      {children}
    </button>
  ),
}));

vi.mock("../model-input-preview-map", () => ({
  ModelInputPreviewMap: ({
    label,
    imageryUrl,
    bbox,
    area,
  }: {
    label: string;
    imageryUrl?: string;
    bbox: number[] | null;
    area?: object;
  }) => (
    <p
      data-testid="footprints-preview"
      data-imagery={imageryUrl}
      data-bbox={JSON.stringify(bbox)}
      data-area={area ? "shown" : "hidden"}
    >
      {label}
    </p>
  ),
}));

vi.mock("@/components/map", () => ({
  MapComponent: () => <div data-testid="mock-map-component" />,
}));

const pickedImage: OAMImageryItem = {
  id: "picked-1",
  bbox: [10, 20, 30, 40],
  geometry: { type: "Polygon", coordinates: [] },
  title: "Picked Vantor Image",
  provider: "Vantor",
  gsd: 0.5,
  acquiredAt: "2024-01-01",
  license: "CC-BY-NC",
  platform: "satellite",
  thumbnailUrl: null,
  assetName: "visual",
  collection: "vantor-opendata",
};

// Applied to the required After tab so Apply is not held back by it.
const appliedAfter: ImagerySelection = {
  source: ImagerySource.OPEN_AERIAL_MAP,
  item: { ...pickedImage, id: "after-1", title: "Applied After Image" },
  tileUrl: "https://example.org/after.json",
  bounds: pickedImage.bbox,
};

const fakeMap = vi.hoisted(() => ({ flyTo: vi.fn(), fitBounds: vi.fn() }));

// Stands in for the search box with the calls it makes (see location-search.test.tsx).
vi.mock("../location-search", () => ({
  LocationSearch: ({
    onPick,
    onPickImagery,
    onClear,
    onQueryChange,
  }: {
    onPick: (result: { bbox: number[] }) => void;
    onPickImagery: (item: OAMImageryItem) => void;
    onClear: () => void;
    onQueryChange: (query: string) => void;
  }) => (
    <>
      <input
        aria-label="Map search"
        onChange={(event) => onQueryChange(event.target.value)}
      />
      <button onClick={() => onPickImagery(pickedImage)}>Pick by name</button>
      <button
        onClick={() => {
          onQueryChange("");
          onPick({ bbox: [85, 27, 86, 28] });
        }}
      >
        Pick place
      </button>
      <button
        onClick={() => {
          onQueryChange("");
          onClear();
        }}
      >
        Clear search
      </button>
    </>
  ),
}));

vi.mock("../oam-imagery-map", () => ({
  OamImageryMap: ({
    onCellSelect,
    onMapReady,
  }: {
    onCellSelect: (cell: object) => void;
    onMapReady: (map: typeof fakeMap) => void;
  }) => (
    <div data-testid="mock-oam-imagery-map" ref={() => onMapReady(fakeMap)}>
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
      const recent = renderHook(() => useRecentImageries());
      act(() => recent.result.current.clearRecentImageries());
      recent.unmount();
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
      expect(
        Boolean(screen.queryByRole("heading", { name: "Imagery to map" })),
      ).toBe(expanded);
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
          collection: "openaerialmap",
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
          collection: "openaerialmap",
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
              imagery: appliedAfter,
            },
            {
              name: "pre",
              label: "Imagery before the event",
              optional: true,
            },
          ]}
        />,
      );

      fireEvent.click(
        screen.getByRole("tab", { name: /Imagery before the event/ }),
      );
      fireEvent.click(screen.getByText("Select Cell"));
      fireEvent.click(await screen.findByText("Cell Image 1"));
      fireEvent.click(screen.getByRole("button", { name: "Apply" }));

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
          collection: "openaerialmap",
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
      fireEvent.click(screen.getByRole("button", { name: "Apply" }));

      expect(mockOnApply).toHaveBeenCalledWith(
        expect.objectContaining({ tileUrl: expect.any(String) }),
        undefined,
      );
    });

    it("lists and selects an image picked by name, and forgets it for the next cell", async () => {
      const cellImage = { ...pickedImage, id: "item-1", title: "Cell Image 1" };
      vi.mocked(searchImagery).mockResolvedValue([cellImage]);
      render(
        <ImageryLocationDialog
          isOpened={true}
          closeDialog={mockCloseDialog}
          onApply={mockOnApply}
        />,
      );

      fireEvent.click(screen.getAllByText("Pick by name")[0]);
      expect(
        (await screen.findAllByText("Picked Vantor Image")).length,
      ).toBeGreaterThan(0);
      fireEvent.click(screen.getByRole("button", { name: "Apply" }));
      expect(mockOnApply).toHaveBeenCalledWith(
        expect.objectContaining({
          item: expect.objectContaining({ id: "picked-1" }),
        }),
        undefined,
      );

      fireEvent.click(screen.getByText("Select Cell"));
      expect(await screen.findByText("Cell Image 1")).toBeInTheDocument();
      expect(screen.queryAllByText("Picked Vantor Image")).toHaveLength(0);
    });

    it("lists an event's images from the world view and frames them, and All events closes the list", async () => {
      const eventImage = {
        ...pickedImage,
        id: "B030001100EF5210",
        title: "Nepal-Flooding-Aug-2026 - [POST] Event Image",
        bbox: [84.4, 26.9, 85.8, 28.0] as OAMImageryItem["bbox"],
      };
      const otherImage = {
        ...eventImage,
        id: "B160001101DA4B10",
        bbox: [85.0, 27.5, 86.0, 29.0] as OAMImageryItem["bbox"],
      };
      vi.mocked(searchImageryByEvent).mockResolvedValue([
        eventImage,
        otherImage,
      ]);
      render(
        <ImageryLocationDialog
          isOpened={true}
          closeDialog={mockCloseDialog}
          onApply={mockOnApply}
        />,
      );
      fireEvent.click(
        await screen.findByRole("button", { name: nepalEvent.title }),
      );
      expect(
        await screen.findByText("2 images in this area"),
      ).toBeInTheDocument();
      expect(searchImageryByEvent).toHaveBeenCalledWith(
        nepalEvent,
        expect.any(AbortSignal),
      );
      expect(searchImagery).not.toHaveBeenCalled();
      expect(fakeMap.fitBounds).toHaveBeenCalledWith([84.4, 26.9, 86.0, 29.0], {
        padding: 40,
      });

      fireEvent.click(screen.getByRole("button", { name: "All events" }));
      await waitFor(() =>
        expect(
          screen.queryByRole("complementary", { name: "Imagery results" }),
        ).toBeNull(),
      );
      fireEvent.click(screen.getByText("Select Cell"));
      await waitFor(() => expect(searchImagery).toHaveBeenCalled());
    });

    it("hides the event filter and doesn't load events when it is turned off", async () => {
      render(
        <ImageryLocationDialog
          isOpened={true}
          closeDialog={mockCloseDialog}
          onApply={mockOnApply}
          isEventFilterEnabled={false}
        />,
      );
      expect(await screen.findByText("Select Cell")).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /^Event:/ })).toBeNull();
      expect(getImageryEvents).not.toHaveBeenCalled();
    });

    it("says so in the list when an event's images fail to load", async () => {
      const failure = new Error("catalog down");
      vi.mocked(searchImageryByEvent).mockRejectedValue(failure);
      render(
        <ImageryLocationDialog
          isOpened={true}
          closeDialog={mockCloseDialog}
          onApply={mockOnApply}
        />,
      );
      fireEvent.click(
        await screen.findByRole("button", { name: nepalEvent.title }),
      );
      expect(
        await screen.findByText("Couldn't load the imagery for this event."),
      ).toBeInTheDocument();
      expect(showErrorToast).not.toHaveBeenCalled();
    });

    it("says so in the list when an area's images fail to load, and retries", async () => {
      const failure = new Error("catalog down");
      vi.mocked(searchImagery).mockRejectedValue(failure);
      render(
        <ImageryLocationDialog
          isOpened={true}
          closeDialog={mockCloseDialog}
          onApply={mockOnApply}
        />,
      );
      fireEvent.click(screen.getByText("Select Cell"));
      expect(
        await screen.findByText("Couldn't load the imagery in this area."),
      ).toBeInTheDocument();
      expect(
        screen.queryByText("No imagery available in this area."),
      ).toBeNull();
      expect(showErrorToast).not.toHaveBeenCalled();

      vi.mocked(searchImagery).mockResolvedValue([]);
      fireEvent.click(screen.getByRole("button", { name: "Try again" }));
      expect(
        await screen.findByText("No imagery available in this area."),
      ).toBeInTheDocument();
      expect(
        screen.queryByText("Couldn't load the imagery in this area."),
      ).toBeNull();
    });

    describe("walking the input tabs", () => {
      const cellImage = {
        id: "item-1",
        bbox: [10, 20, 30, 40] as OAMImageryItem["bbox"],
        geometry: { type: "Polygon" as const, coordinates: [] },
        title: "Cell Image 1",
        provider: "HOT",
        gsd: 0.5,
        acquiredAt: "2024-01-01",
        license: "CC-BY",
        platform: "drone",
        thumbnailUrl: null,
        assetName: "visual",
        collection: "openaerialmap",
      };
      const footprints = {
        name: "buildings_geojson_uri",
        label: "Building footprints",
        optional: false,
        geoJSON: {
          input: {
            key: "buildings_geojson_uri",
            label: "Building footprints",
            noun: "footprints",
            items: "buildings",
            osmTags: { building: ["*"] },
            geometryType: "polygon" as const,
          },
          value: { source: "raw-data" as const },
        },
      };
      const onApplyGeoJSON = vi.fn();
      const dialog = (
        inputTabs: ComponentProps<typeof ImageryLocationDialog>["inputTabs"],
        isOpened = true,
      ) => (
        <ImageryLocationDialog
          isOpened={isOpened}
          closeDialog={mockCloseDialog}
          onApply={mockOnApply}
          onApplyGeoJSON={onApplyGeoJSON}
          inputTabs={inputTabs}
        />
      );
      const pickImage = async () => {
        fireEvent.click(screen.getByText("Select Cell"));
        fireEvent.click(await screen.findByText("Cell Image 1"));
      };

      beforeEach(() => {
        vi.mocked(searchImagery).mockResolvedValue([cellImage]);
      });

      it("moves to the next tab with Next and keeps the choice made there", async () => {
        render(
          dialog([
            { name: "post", label: "After", optional: false },
            { name: "pre", label: "Before", optional: true },
          ]),
        );
        await pickImage();
        fireEvent.click(screen.getByRole("button", { name: "Next" }));

        expect(screen.getByRole("tab", { name: /Before/ })).toHaveAttribute(
          "aria-selected",
          "true",
        );
        expect(mockOnApply).not.toHaveBeenCalled();
        fireEvent.click(screen.getByRole("tab", { name: /After/ }));
        expect(
          await screen.findByRole("button", {
            name: /Cell Image 1/,
            pressed: true,
          }),
        ).toBeInTheDocument();
      });

      it("applies every tab at once from the last one", async () => {
        render(
          dialog([
            { name: "post", label: "After", optional: false },
            footprints,
          ]),
        );
        await pickImage();
        fireEvent.click(screen.getByRole("button", { name: "Next" }));
        fireEvent.click(screen.getByRole("radio", { name: "File or link" }));
        fireEvent.change(screen.getByPlaceholderText("https://"), {
          target: { value: "https://example.org/b.geojson" },
        });
        expect(mockOnApply).not.toHaveBeenCalled();
        fireEvent.click(screen.getByRole("button", { name: "Apply" }));

        expect(mockOnApply).toHaveBeenCalledWith(
          expect.objectContaining({ item: cellImage }),
          "post",
        );
        expect(onApplyGeoJSON).toHaveBeenCalledWith("buildings_geojson_uri", {
          source: "link",
          url: "https://example.org/b.geojson",
        });
        expect(mockCloseDialog).toHaveBeenCalled();
      });

      it("applies an unchanged Before again after a new After image", async () => {
        const appliedBefore = {
          ...appliedAfter,
          tileUrl: "https://example.org/before.json",
        };
        render(
          dialog([
            {
              name: "post",
              label: "After",
              optional: false,
              imagery: appliedAfter,
            },
            {
              name: "pre",
              label: "Before",
              optional: false,
              imagery: appliedBefore,
            },
          ]),
        );
        await pickImage();
        fireEvent.click(screen.getByRole("button", { name: "Next" }));
        fireEvent.click(screen.getByRole("button", { name: "Apply" }));

        expect(mockOnApply.mock.calls).toEqual([
          [expect.objectContaining({ item: cellImage }), "post"],
          [appliedBefore, "pre"],
        ]);
      });

      it("keeps the footprints Apply off while the required After tab is empty", () => {
        render(
          dialog([
            { name: "post", label: "After", optional: false },
            footprints,
          ]),
        );
        fireEvent.click(
          screen.getByRole("tab", { name: "Building footprints *" }),
        );

        expect(screen.getByRole("button", { name: "Apply" })).toBeDisabled();
      });

      it("keeps Apply off on the last tab while an earlier required tab is empty", () => {
        render(
          dialog([
            { name: "post", label: "After", optional: false },
            { name: "pre", label: "Before", optional: true },
          ]),
        );
        fireEvent.click(screen.getByRole("tab", { name: /Before/ }));

        expect(screen.getByRole("button", { name: "Apply" })).toBeDisabled();
      });

      it("has a single Apply, and no Next, with one input", async () => {
        render(dialog(undefined));
        await pickImage();

        expect(screen.queryByRole("button", { name: "Next" })).toBeNull();
        fireEvent.click(screen.getByRole("button", { name: "Apply" }));
        expect(mockOnApply).toHaveBeenCalledWith(
          expect.objectContaining({ item: cellImage }),
          undefined,
        );
      });

      it("applies the image with the default footprints source when the footprints tab is left as is", async () => {
        render(
          dialog([
            { name: "post", label: "After", optional: false },
            footprints,
          ]),
        );
        await pickImage();
        // The footprints panel's Apply takes the place of the imagery tab's Next.
        const actions = screen.getByRole("button", {
          name: "Next",
        }).parentElement?.parentElement;
        fireEvent.click(screen.getByRole("button", { name: "Next" }));
        expect(
          screen.getByRole("button", { name: "Apply" }).parentElement
            ?.parentElement,
        ).toBe(actions);
        fireEvent.click(screen.getByRole("button", { name: "Apply" }));

        expect(mockOnApply).toHaveBeenCalledWith(
          expect.objectContaining({ item: cellImage }),
          "post",
        );
        expect(onApplyGeoJSON).toHaveBeenCalledWith("buildings_geojson_uri", {
          source: "raw-data",
        });
        expect(mockCloseDialog).toHaveBeenCalled();
      });

      it.each([
        {
          case: "elsewhere",
          area: [0, 0, 1, 1],
          bbox: [10, 20, 30, 40],
          shown: "hidden",
          fetch: false,
        },
        {
          case: "over the area",
          area: [12, 22, 13, 23],
          bbox: [12, 22, 13, 23],
          shown: "shown",
          fetch: true,
        },
      ])(
        "previews the footprints on an image picked $case but not yet applied",
        async ({ area, bbox, shown, fetch }) => {
          render(
            <ImageryLocationDialog
              isOpened={true}
              closeDialog={mockCloseDialog}
              onApply={mockOnApply}
              onApplyGeoJSON={onApplyGeoJSON}
              area={area as [number, number, number, number]}
              previewArea={{ grid: { x: 1, y: 1, z: 18 } }}
              previewImageryUrl="https://example.org/applied.json"
              inputTabs={[
                {
                  name: "post",
                  label: "After",
                  optional: false,
                  imagery: appliedAfter,
                },
                footprints,
              ]}
            />,
          );
          await pickImage();
          fireEvent.click(screen.getByRole("button", { name: "Next" }));

          const preview = screen.getByTestId("footprints-preview");
          expect(preview).toHaveAttribute(
            "data-imagery",
            "https://oam.example.com/WebMercatorQuad/tilejson.json?assets=visual",
          );
          expect(preview).toHaveAttribute("data-bbox", JSON.stringify(bbox));
          expect(preview).toHaveAttribute("data-area", shown);
          expect(screen.getByRole("button", { name: "Fetch" })).toHaveProperty(
            "disabled",
            !fetch,
          );
          expect(
            screen.queryByText(
              "Apply the imagery to fetch footprints for its area.",
            ) === null,
          ).toBe(fetch);
        },
      );

      it("applies custom imagery typed into the form from the header button", async () => {
        render(dialog(undefined));
        fireEvent.click(screen.getByText("Custom Imagery"));
        expect(screen.getByRole("button", { name: "Apply" })).toBeDisabled();
        fireEvent.change(screen.getByPlaceholderText(/tiles\.example\.com/), {
          target: { value: "https://example.org/{z}/{x}/{y}.png" },
        });
        fireEvent.click(screen.getByRole("button", { name: "Apply" }));

        expect(mockOnApply).toHaveBeenCalledWith(
          expect.objectContaining({
            source: ImagerySource.CUSTOM,
            tileUrl: "https://example.org/{z}/{x}/{y}.png",
          }),
          undefined,
        );
      });

      it("keeps Next off on a required tab until an image is chosen", async () => {
        render(
          dialog([
            { name: "post", label: "After", optional: false },
            { name: "pre", label: "Before", optional: true },
          ]),
        );
        expect(screen.getByRole("button", { name: "Next" })).toBeDisabled();
        await pickImage();
        expect(screen.getByRole("button", { name: "Next" })).toBeEnabled();
      });

      it("allows Next on an optional tab with nothing chosen, but not Apply without the required input", async () => {
        render(
          dialog([
            { name: "pre", label: "Before", optional: true },
            { name: "post", label: "After", optional: false },
          ]),
        );
        fireEvent.click(screen.getByRole("button", { name: "Next" }));

        expect(screen.getByRole("tab", { name: /After/ })).toHaveAttribute(
          "aria-selected",
          "true",
        );
        expect(screen.getByRole("button", { name: "Apply" })).toBeDisabled();
      });

      it("drops the kept choices when the dialog closes", async () => {
        const tabs = [
          { name: "post", label: "After", optional: false },
          { name: "pre", label: "Before", optional: true },
        ];
        const { rerender } = render(dialog(tabs));
        await pickImage();
        fireEvent.click(screen.getByRole("button", { name: "Next" }));
        rerender(dialog(tabs, false));
        rerender(dialog(tabs, true));
        fireEvent.click(screen.getByRole("tab", { name: /After/ }));

        expect(screen.queryByText("Cell Image 1")).not.toBeInTheDocument();
        expect(screen.getByRole("button", { name: "Next" })).toBeDisabled();
        expect(mockOnApply).not.toHaveBeenCalled();
      });
    });

    describe("map search box", () => {
      const scenes = [
        { ...pickedImage, id: "a", title: "Vantor LG06 Image A" },
        { ...pickedImage, id: "b", title: "Vantor WV02 Image B" },
      ];
      const openList = async () => {
        vi.mocked(searchImagery).mockResolvedValue(scenes);
        render(
          <ImageryLocationDialog
            isOpened={true}
            closeDialog={mockCloseDialog}
            onApply={mockOnApply}
          />,
        );
        fireEvent.click(screen.getByText("Select Cell"));
        expect(await screen.findByText(/2 images/)).toBeInTheDocument();
      };
      const type = (value: string) =>
        fireEvent.change(screen.getByLabelText("Map search"), {
          target: { value },
        });

      it("filters the open list and resets it when a place is picked", async () => {
        await openList();
        type("lg06");
        expect(screen.getByText(/1 image /)).toBeInTheDocument();
        expect(screen.queryByText("Vantor WV02 Image B")).toBeNull();

        fireEvent.click(screen.getByText("Pick place"));
        expect(fakeMap.fitBounds).toHaveBeenCalled();
        expect(screen.getByText(/2 images/)).toBeInTheDocument();
      });

      it("shows the empty message when nothing in the list matches", async () => {
        await openList();
        type("no such scene");
        expect(
          screen.getByText("No imagery matches the selected filters."),
        ).toBeInTheDocument();
      });

      it("only resets the filter on clear while a list is open", async () => {
        await openList();
        type("lg06");
        fireEvent.click(screen.getByText("Clear search"));
        expect(screen.getByText(/2 images/)).toBeInTheDocument();
        expect(fakeMap.flyTo).not.toHaveBeenCalled();
      });

      it.runIf(!expanded)(
        "drops the filter with the box when custom imagery is picked and back",
        async () => {
          await openList();
          type("lg06");
          fireEvent.click(screen.getByText("Custom Imagery"));
          fireEvent.click(screen.getByText("OpenAerialMap"));
          expect(await screen.findByText(/2 images/)).toBeInTheDocument();
        },
      );

      it("flies to the world on clear when no list is open", () => {
        render(
          <ImageryLocationDialog
            isOpened={true}
            closeDialog={mockCloseDialog}
            onApply={mockOnApply}
          />,
        );
        fireEvent.click(screen.getByText("Clear search"));
        expect(fakeMap.flyTo).toHaveBeenCalledWith({
          center: [0, 20],
          zoom: 1.4,
        });
      });
    });

    it("keeps an image picked in one tab when another tab opens", async () => {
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
          collection: "openaerialmap",
        },
      ]);
      render(
        <ImageryLocationDialog
          isOpened={true}
          closeDialog={mockCloseDialog}
          onApply={mockOnApply}
          inputTabs={[
            { name: "post", label: "After", optional: false },
            { name: "pre", label: "Before", optional: true },
          ]}
        />,
      );

      fireEvent.click(screen.getByText("Select Cell"));
      fireEvent.click(await screen.findByText("Cell Image 1"));
      fireEvent.click(screen.getByRole("tab", { name: /Before/ }));

      expect(screen.queryByText("Cell Image 1")).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole("tab", { name: /After/ }));
      expect(
        await screen.findByRole("button", {
          name: /Cell Image 1/,
          pressed: true,
        }),
      ).toBeInTheDocument();
      expect(mockOnApply).not.toHaveBeenCalled();
    });

    it("marks required inputs with an asterisk and optional ones with nothing", () => {
      render(
        <ImageryLocationDialog
          isOpened={true}
          closeDialog={mockCloseDialog}
          onApply={mockOnApply}
          inputTabs={[
            { name: "post", label: "After", optional: false },
            { name: "pre", label: "Before", optional: true },
          ]}
        />,
      );

      expect(screen.getByRole("tab", { name: "After *" })).toBeInTheDocument();
      expect(screen.getByRole("tab", { name: "Before" })).toBeInTheDocument();
      const tabs = screen.getByRole("tablist", { name: "Model input" });
      expect(tabs).not.toHaveTextContent(/optional|chosen/);
    });

    it("shows a GeoJSON input's sources instead of the imagery map in its tab", () => {
      const onApplyGeoJSON = vi.fn();
      render(
        <ImageryLocationDialog
          isOpened={true}
          closeDialog={mockCloseDialog}
          onApply={mockOnApply}
          onApplyGeoJSON={onApplyGeoJSON}
          inputTabs={[
            {
              name: "post",
              label: "After",
              optional: false,
              imagery: appliedAfter,
            },
            {
              name: "buildings_geojson_uri",
              label: "Building footprints",
              optional: false,
              geoJSON: {
                input: {
                  key: "buildings_geojson_uri",
                  label: "Building footprints",
                  noun: "footprints",
                  items: "buildings",
                  osmTags: { building: ["*"] },
                  geometryType: "polygon",
                },
                value: { source: "raw-data" },
              },
            },
          ]}
        />,
      );
      fireEvent.click(
        screen.getByRole("tab", { name: "Building footprints *" }),
      );
      expect(
        screen.queryByText(/Select an imagery source|Choose OpenAerialMap/),
      ).not.toBeInTheDocument();
      expect(screen.getByText("building=*")).toBeInTheDocument();
      expect(screen.getByText("Preview")).toBeInTheDocument();
      expect(
        screen.queryByRole("radiogroup", { name: "Imagery source" }),
      ).toBeNull();

      fireEvent.click(screen.getByRole("radio", { name: "File or link" }));
      fireEvent.change(screen.getByPlaceholderText("https://"), {
        target: { value: "https://example.org/b.geojson" },
      });
      fireEvent.click(screen.getByRole("button", { name: "Apply" }));
      expect(onApplyGeoJSON).toHaveBeenCalledWith("buildings_geojson_uri", {
        source: "link",
        url: "https://example.org/b.geojson",
      });
      expect(mockCloseDialog).toHaveBeenCalled();
    });

    it("reopens a GeoJSON tab on its applied source, dropping edits that were not applied", () => {
      const tabs = [
        { name: "post", label: "After", optional: false },
        {
          name: "buildings_geojson_uri",
          label: "Building footprints",
          optional: false,
          geoJSON: {
            input: {
              key: "buildings_geojson_uri",
              label: "Building footprints",
              noun: "footprints",
              items: "buildings",
              osmTags: { building: ["*"] },
              geometryType: "polygon" as const,
            },
            value: {
              source: "link" as const,
              url: "https://example.org/applied.geojson",
            },
          },
        },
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
      fireEvent.click(
        screen.getByRole("tab", { name: "Building footprints *" }),
      );
      fireEvent.change(screen.getByPlaceholderText("https://"), {
        target: { value: "https://example.org/edited.geojson" },
      });
      rerender(dialog(false));
      rerender(dialog(true));

      expect(
        screen.getByRole("radio", { name: "File or link" }),
      ).toHaveAttribute("aria-checked", "true");
      expect(screen.getByPlaceholderText("https://")).toHaveValue(
        "https://example.org/applied.geojson",
      );
    });

    it("reopens on the same tab, dropping an image that was not applied", async () => {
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
          collection: "openaerialmap",
        },
      ]);
      const tabs = [
        { name: "post", label: "After", optional: false },
        { name: "pre", label: "Before", optional: true },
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

      expect(screen.getByRole("tab", { name: /Before/ })).toHaveAttribute(
        "aria-selected",
        "true",
      );
      expect(screen.queryByText("Cell Image 1")).not.toBeInTheDocument();
      expect(mockOnApply).not.toHaveBeenCalled();
    });

    it.each([
      ["After", "post"],
      ["Before", "pre"],
    ])(
      "reopens the %s tab on its applied image, selected, and moves on without applying it again",
      async (label, name) => {
        vi.mocked(searchImagery).mockResolvedValue([]);
        const applied: ImagerySelection = {
          source: ImagerySource.OPEN_AERIAL_MAP,
          item: pickedImage,
          tileUrl: "https://example.org/tiles.json",
          bounds: pickedImage.bbox,
        };
        const tabs = [
          { name: "post", label: "After", optional: false },
          { name: "pre", label: "Before", optional: true },
        ].map((tab) => ({
          ...tab,
          imagery:
            tab.name === name
              ? applied
              : tab.name === "post"
                ? appliedAfter
                : null,
        }));
        const dialog = (isOpened: boolean) => (
          <ImageryLocationDialog
            isOpened={isOpened}
            closeDialog={mockCloseDialog}
            onApply={mockOnApply}
            inputTabs={tabs}
          />
        );
        const { rerender } = render(dialog(false));
        rerender(dialog(true));
        fireEvent.click(screen.getByRole("tab", { name: new RegExp(label) }));

        expect(
          await screen.findByRole("button", {
            name: /Picked Vantor Image/,
            pressed: true,
          }),
        ).toBeInTheDocument();
        fireEvent.click(
          screen.getByRole("button", {
            name: name === "pre" ? "Apply" : "Next",
          }),
        );
        expect(mockOnApply).not.toHaveBeenCalled();
        if (name === "pre") {
          expect(mockCloseDialog).toHaveBeenCalled();
        } else {
          expect(screen.getByRole("tab", { name: /Before/ })).toHaveAttribute(
            "aria-selected",
            "true",
          );
        }

        const other = label === "After" ? "Before" : "After";
        fireEvent.click(screen.getByRole("tab", { name: new RegExp(other) }));
        await waitFor(() =>
          expect(screen.queryAllByText("Picked Vantor Image")).toHaveLength(0),
        );
      },
    );

    it("applies imagery picked from Recent", () => {
      const used: ImagerySelection = {
        source: ImagerySource.CUSTOM,
        tileUrl: "https://example.org/used/{z}/{x}/{y}.png",
        tileServiceType: TileServiceType.XYZ,
        bounds: null,
      };
      const recent = renderHook(() => useRecentImageries());
      act(() =>
        recent.result.current.addRecentImagery({
          id: "used",
          title: "Used before",
          sourceLabel: "Custom",
          country: "",
          countryCode: "",
          tileUrl: used.tileUrl,
          bounds: null,
          selection: used,
          thumbnailUrl: null,
          addedAt: "2026-12-01T00:00:00Z",
        }),
      );
      render(
        <ImageryLocationDialog
          isOpened={true}
          closeDialog={mockCloseDialog}
          onApply={mockOnApply}
        />,
      );
      fireEvent.click(screen.getByRole("radio", { name: "Recent" }));
      fireEvent.click(screen.getByRole("button", { name: /Used before/ }));
      fireEvent.click(screen.getByRole("button", { name: /Apply/ }));
      expect(mockOnApply).toHaveBeenCalledWith(used, undefined);
    });

    it("offers Recent in basic mode, without custom imagery", () => {
      const recent = renderHook(() => useRecentImageries());
      const entry = (id: string, selection: ImagerySelection) => ({
        id,
        title: id,
        sourceLabel: "",
        country: "",
        countryCode: "",
        tileUrl: selection.tileUrl,
        bounds: null,
        selection,
        thumbnailUrl: null,
        addedAt: "2026-12-01T00:00:00Z",
      });
      act(() => {
        recent.result.current.addRecentImagery(
          entry("Custom one", {
            source: ImagerySource.CUSTOM,
            tileUrl: "https://example.org/{z}/{x}/{y}.png",
            tileServiceType: TileServiceType.XYZ,
            bounds: null,
          }),
        );
        recent.result.current.addRecentImagery(
          entry("Catalog one", appliedAfter),
        );
      });
      render(
        <ImageryLocationDialog
          isOpened={true}
          closeDialog={mockCloseDialog}
          onApply={mockOnApply}
          isCustomImageryEnabled={false}
        />,
      );
      expect(
        screen.queryByRole("radio", { name: "Custom Imagery" }),
      ).toBeNull();
      fireEvent.click(screen.getByRole("radio", { name: "Recent" }));
      expect(
        screen.getByRole("button", { name: /Catalog one/ }),
      ).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /Custom one/ })).toBeNull();
      expect(
        document.querySelector(".imagery-selector__header--single-source"),
      ).toBeNull();
    });

    it("shows no Recent option before any imagery was used", () => {
      render(
        <ImageryLocationDialog
          isOpened={true}
          closeDialog={mockCloseDialog}
          onApply={mockOnApply}
        />,
      );
      expect(screen.queryByRole("radio", { name: "Recent" })).toBeNull();
    });

    it("reopens on applied custom imagery", () => {
      const applied: ImagerySelection = {
        source: ImagerySource.CUSTOM,
        tileUrl: "https://example.org/{z}/{x}/{y}.png",
        tileServiceType: TileServiceType.XYZ,
        bounds: null,
      };
      render(
        <ImageryLocationDialog
          isOpened={true}
          closeDialog={mockCloseDialog}
          onApply={mockOnApply}
          appliedImagery={applied}
        />,
      );

      expect(
        screen.getByDisplayValue("https://example.org/{z}/{x}/{y}.png"),
      ).toBeInTheDocument();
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

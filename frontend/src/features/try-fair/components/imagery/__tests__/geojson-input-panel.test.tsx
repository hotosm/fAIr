import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import type { ChangeEvent, ComponentProps } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GeoJSONInputPanel } from "@/features/try-fair/components/imagery/geojson-input-panel";
import {
  fetchFeatureCollection,
  fetchOSMFeatures,
  mapRequestGeoJSONUrl,
  uploadGeoJSONInput,
} from "@/features/try-fair/api/model-input-sources";
import type { GeoJSONInput } from "@/features/try-fair/utils/model-inputs";
import type { BBOX } from "@/types";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { getPredictions } from "@/features/user-profile/api/get-predictions";

vi.mock("@/features/try-fair/api/model-input-sources", () => ({
  uploadGeoJSONInput: vi.fn(),
  fetchOSMFeatures: vi.fn(),
  fetchFeatureCollection: vi.fn(),
  mapRequestGeoJSONUrl: vi.fn(),
}));
vi.mock(
  "@/features/try-fair/components/imagery/model-input-preview-map",
  () => ({
    ModelInputPreviewMap: ({ label }: { label: string }) => (
      <p data-testid="preview">{label}</p>
    ),
  }),
);
vi.mock("@/components/ui/button", () => ({
  Button: ({ children, onClick, disabled }: ComponentProps<"button">) => (
    <button onClick={onClick} disabled={disabled}>
      {children}
    </button>
  ),
}));
vi.mock("@/components/ui/form", () => ({
  Select: ({
    label,
    options,
    defaultValue,
    handleChange,
  }: {
    label?: string;
    options: { name: string; value: string }[];
    defaultValue: string;
    handleChange: (value: string) => void;
  }) => (
    <select
      aria-label={label}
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
  Input: ({
    value,
    handleInput,
    placeholder,
  }: {
    value: string;
    handleInput: (event: ChangeEvent<HTMLInputElement>) => void;
    placeholder?: string;
  }) => (
    <input value={value} onChange={handleInput} placeholder={placeholder} />
  ),
}));
vi.mock("@/app/providers/auth-provider", () => ({
  useAuth: () => ({ user: { osm_id: 7 } }),
}));
const predictions = vi.hoisted(() => ({
  results: [] as unknown[],
  next: [] as unknown[],
}));
vi.mock("@/features/user-profile/api/get-predictions", () => ({
  getPredictions: vi.fn(
    async (
      _search?: string,
      _ordering?: string,
      _user?: number,
      offset?: number,
    ) => ({
      results: offset ? predictions.next : predictions.results,
      hasNext: !offset && predictions.next.length > 0,
    }),
  ),
}));

const input: GeoJSONInput = {
  key: "buildings_geojson_uri",
  label: "Building footprints",
  noun: "footprints",
  items: "buildings",
  osmTags: { building: ["*"], "destroyed:building": ["*"] },
  geometryType: "polygon",
};
const bbox: BBOX = [85.14, 27.92, 85.15, 27.93];

const square = (properties: Record<string, unknown>) => ({
  type: "Feature" as const,
  properties,
  geometry: {
    type: "Polygon" as const,
    coordinates: [
      [
        [85.145, 27.925],
        [85.146, 27.925],
        [85.146, 27.926],
        [85.145, 27.925],
      ],
    ],
  },
});
const collection = (...features: ReturnType<typeof square>[]) => ({
  type: "FeatureCollection" as const,
  features,
});

const renderPanel = (
  value: ComponentProps<typeof GeoJSONInputPanel>["value"],
) => {
  const onApply = vi.fn();
  const client = new QueryClient();
  const view = render(
    <QueryClientProvider client={client}>
      <GeoJSONInputPanel
        input={input}
        value={value}
        onApply={onApply}
        submitLabel="Apply"
        actionsTarget={document.body}
        bbox={bbox}
      />
    </QueryClientProvider>,
  );
  return { onApply, ...view };
};

const apply = () => screen.getByRole("button", { name: "Apply" });

// jsdom's File has no text().
const geoJSONFile = (content: string, name: string) =>
  Object.assign(new File([content], name), { text: async () => content });

describe("GeoJSONInputPanel", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    predictions.results = [];
    predictions.next = [];
  });
  afterEach(cleanup);

  it("fetches the edited tags, counts each one and applies them", async () => {
    (fetchOSMFeatures as ReturnType<typeof vi.fn>).mockResolvedValue(
      collection(
        square({ tags: { building: "yes" } }),
        square({ tags: { building: "house" } }),
        square({ tags: { "ruins:building": "yes" } }),
      ),
    );
    const { onApply } = renderPanel({ source: "raw-data" });
    expect(screen.getByText("building=*")).toBeInTheDocument();
    // The model's default source can be applied as it is.
    expect(apply()).toBeEnabled();
    expect(screen.getByTestId("preview")).toHaveTextContent("Preview");

    fireEvent.click(
      screen.getByRole("button", { name: "Remove destroyed:building=*" }),
    );
    const add = screen.getByLabelText("Add a tag");
    fireEvent.change(add, { target: { value: "ruins:building" } });
    fireEvent.keyDown(add, { key: "Enter" });
    fireEvent.click(screen.getByRole("button", { name: "Fetch" }));

    const tags = { building: ["*"], "ruins:building": ["*"] };
    await screen.findByText(
      "Fetched 3 buildings from the Raw Data API, just now.",
    );
    expect(fetchOSMFeatures).toHaveBeenCalledWith(
      "raw-data",
      tags,
      "polygon",
      bbox,
      expect.any(AbortSignal),
    );
    expect(screen.getByText("2 found")).toBeInTheDocument();
    expect(screen.getByText("1 found")).toBeInTheDocument();
    expect(screen.getByTestId("preview")).toHaveTextContent(
      "3 buildings in the selected area",
    );
    expect(
      screen.getByRole("button", { name: "Fetch again" }),
    ).toBeInTheDocument();

    fireEvent.click(apply());
    expect(onApply).toHaveBeenCalledWith({ source: "raw-data", tags });

    fireEvent.click(
      screen.getByRole("button", { name: "Remove ruins:building=*" }),
    );
    expect(screen.queryByText("2 found")).not.toBeInTheDocument();
    expect(screen.getByTestId("preview")).toHaveTextContent("Preview");
  });

  it("shortens a tag with many values to its first value and a count, keeping the rest on hover", () => {
    renderPanel({
      source: "raw-data",
      tags: {
        highway: ["motorway", "trunk", "primary", "secondary"],
        building: ["yes", "house"],
      },
    });
    expect(screen.getByText("highway=motorway +3")).toHaveAttribute(
      "title",
      "Edit highway=motorway|trunk|primary|secondary",
    );
    expect(screen.getByText("building=yes|house")).toBeInTheDocument();
  });

  it("keeps the fetched counts when a tag is opened for editing and left unchanged", async () => {
    (fetchOSMFeatures as ReturnType<typeof vi.fn>).mockResolvedValue(
      collection(square({ tags: { building: "yes" } })),
    );
    renderPanel({ source: "raw-data" });
    fireEvent.click(screen.getByRole("button", { name: "Fetch" }));
    await screen.findByText("1 found");

    fireEvent.click(screen.getByText("building=*"));
    fireEvent.blur(screen.getByLabelText("Add a tag"));

    expect(screen.getByText("1 found")).toBeInTheDocument();
    expect(screen.getByLabelText("Add a tag")).toHaveValue("");
  });

  it("replaces the edited tag when its key is changed", () => {
    renderPanel({ source: "raw-data" });
    fireEvent.click(screen.getByText("destroyed:building=*"));
    const tagInput = screen.getByLabelText("Add a tag");
    fireEvent.change(tagInput, { target: { value: "ruins:building=*" } });
    fireEvent.keyDown(tagInput, { key: "Enter" });
    expect(screen.getByText("ruins:building=*")).toBeInTheDocument();
    expect(screen.queryByText("destroyed:building=*")).toBeNull();
    expect(screen.getByText("building=*")).toBeInTheDocument();
  });

  it("does not take focus from the tag input when a tag is pressed", () => {
    renderPanel({ source: "raw-data" });
    expect(fireEvent.mouseDown(screen.getByText("building=*"))).toBe(false);
  });

  it("loads a tag into the input to edit it, replacing it on save", () => {
    renderPanel({
      source: "raw-data",
      tags: { highway: ["motorway", "trunk", "primary", "secondary"] },
    });
    fireEvent.click(screen.getByText("highway=motorway +3"));
    const tagInput = screen.getByLabelText("Add a tag");
    expect(tagInput).toHaveValue("highway=motorway|trunk|primary|secondary");
    fireEvent.change(tagInput, { target: { value: "highway=motorway|trunk" } });
    fireEvent.blur(tagInput);
    expect(screen.getByText("highway=motorway|trunk")).toBeInTheDocument();
    expect(screen.queryByText("highway=motorway +3")).toBeNull();
  });

  it("applies Postpass with the model's own tags", () => {
    const { onApply } = renderPanel({ source: "raw-data" });
    fireEvent.change(screen.getByLabelText("Fetch from"), {
      target: { value: "postpass" },
    });
    fireEvent.click(apply());
    expect(onApply).toHaveBeenCalledWith({ source: "postpass" });
  });

  it("lists the user's finished map requests and uses the chosen result", async () => {
    predictions.results = [
      {
        id: 12,
        description: "Trishuli damage",
        model_title: "DINO Building Damage",
        status: "completed",
        results_ready: true,
        user: { osm_id: 7 },
      },
      {
        id: 13,
        description: "Still running",
        status: "running",
        results_ready: false,
        user: { osm_id: 7 },
      },
      {
        id: 15,
        description: "Completed, results not written",
        status: "completed",
        results_ready: false,
        user: { osm_id: 7 },
      },
      {
        id: 14,
        description: "Someone else's",
        status: "completed",
        results_ready: true,
        user: { osm_id: 8 },
      },
    ];
    (mapRequestGeoJSONUrl as ReturnType<typeof vi.fn>).mockResolvedValue(
      "https://minio.example.org/12.geojson?sig",
    );
    (fetchFeatureCollection as ReturnType<typeof vi.fn>).mockResolvedValue(
      collection(square({}), square({})),
    );
    const { onApply } = renderPanel({ source: "raw-data" });

    fireEvent.click(screen.getByRole("radio", { name: "My map request" }));
    await screen.findByRole("radio", { name: /Trishuli damage/ });
    expect(getPredictions).toHaveBeenCalledWith(
      undefined,
      "-id",
      7,
      0,
      "completed",
    );
    expect(screen.queryByText("Still running")).not.toBeInTheDocument();
    expect(screen.queryByText("Someone else's")).not.toBeInTheDocument();
    expect(
      screen.queryByText("Completed, results not written"),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: /Trishuli damage/ }));

    await screen.findByText("Loaded 2 buildings from map request #12.");
    expect(mapRequestGeoJSONUrl).toHaveBeenCalledWith(12);
    expect(fetchFeatureCollection).toHaveBeenCalledWith(
      "https://minio.example.org/12.geojson?sig",
      expect.any(AbortSignal),
    );
    fireEvent.click(apply());
    expect(onApply).toHaveBeenCalledWith({
      source: "map-request",
      id: 12,
      name: "Trishuli damage",
    });
  });

  it("loads and applies a link only once it is an https URL", async () => {
    (fetchFeatureCollection as ReturnType<typeof vi.fn>).mockResolvedValue(
      collection(square({})),
    );
    const { onApply } = renderPanel({ source: "raw-data" });
    fireEvent.click(screen.getByRole("radio", { name: "File or link" }));
    expect(
      screen.getByText(
        "GeoJSON with building polygons over the selected area.",
      ),
    ).toBeInTheDocument();
    const field = screen.getByPlaceholderText("https://");

    fireEvent.change(field, {
      target: { value: "ftp://example.org/b.geojson" },
    });
    expect(apply()).toBeDisabled();
    expect(screen.getByRole("button", { name: "Load" })).toBeDisabled();

    fireEvent.change(field, {
      target: { value: "https://example.org/b.geojson" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Load" }));
    await screen.findByText("Loaded 1 building from the link.");
    expect(
      screen.getByRole("button", { name: "Load again" }),
    ).toBeInTheDocument();
    fireEvent.click(apply());
    expect(onApply).toHaveBeenCalledWith({
      source: "link",
      url: "https://example.org/b.geojson",
    });
  });

  it("previews a dropped file and uploads it on Apply", async () => {
    (uploadGeoJSONInput as ReturnType<typeof vi.fn>).mockResolvedValue(
      "https://api.example.org/predictions/uploads/abc/",
    );
    const { onApply } = renderPanel({ source: "raw-data" });
    fireEvent.click(screen.getByRole("radio", { name: "File or link" }));
    const file = geoJSONFile(
      JSON.stringify(collection(square({}), square({}))),
      "trishuli.geojson",
    );
    fireEvent.change(screen.getByLabelText("Footprints file"), {
      target: { files: [file] },
    });

    await screen.findByText("Loaded 2 buildings from trishuli.geojson.");
    fireEvent.click(apply());
    await waitFor(() =>
      expect(onApply).toHaveBeenCalledWith({
        source: "file",
        url: "https://api.example.org/predictions/uploads/abc/",
        name: "trishuli.geojson",
      }),
    );
    expect(uploadGeoJSONInput).toHaveBeenCalledWith(file);
  });

  it("refuses a file that is not a FeatureCollection", async () => {
    renderPanel({ source: "raw-data" });
    fireEvent.click(screen.getByRole("radio", { name: "File or link" }));
    fireEvent.change(screen.getByLabelText("Footprints file"), {
      target: {
        files: [geoJSONFile('{"type":"Feature"}', "one.geojson")],
      },
    });
    await screen.findByText(
      "This file is not a GeoJSON FeatureCollection. Choose another file.",
    );
    expect(apply()).toBeDisabled();
  });

  it("resets to OpenStreetMap from the Raw Data API with the model's tags", () => {
    (fetchFeatureCollection as ReturnType<typeof vi.fn>).mockResolvedValue(
      collection(),
    );
    const { onApply } = renderPanel({
      source: "postpass",
      tags: { building: ["*"] },
    });
    expect(screen.queryByText("destroyed:building=*")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Reset" }));
    expect(screen.getByText("destroyed:building=*")).toBeInTheDocument();
    fireEvent.click(apply());
    expect(onApply).toHaveBeenCalledWith({ source: "raw-data" });
  });

  it.each([
    [
      "edited OpenStreetMap tags",
      { source: "postpass", tags: { "ruins:building": ["*"] } },
      "OpenStreetMap",
      () => {
        expect(screen.getByText("ruins:building=*")).toBeInTheDocument();
        expect(screen.queryByText("building=*")).not.toBeInTheDocument();
        expect(screen.getByLabelText("Fetch from")).toHaveValue("postpass");
      },
    ],
    [
      "a map request",
      { source: "map-request", id: 12, name: "Trishuli damage" },
      "My map request",
      async () => {
        expect(
          await screen.findByRole("radio", { name: /Trishuli damage/ }),
        ).toHaveAttribute("aria-checked", "true");
        await screen.findAllByText(/1 building/);
      },
    ],
    [
      "a link",
      { source: "link", url: "https://example.org/b.geojson" },
      "File or link",
      async () => {
        expect(screen.getByPlaceholderText("https://")).toHaveValue(
          "https://example.org/b.geojson",
        );
        await screen.findAllByText(/1 building/);
      },
    ],
    [
      "a file",
      {
        source: "file",
        url: "https://minio.example.org/f.geojson",
        name: "trishuli.geojson",
      },
      "File or link",
      async () => {
        expect(
          screen.getByText(/trishuli\.geojson\. Drop a file here/),
        ).toBeInTheDocument();
        await screen.findAllByText(/1 building/);
      },
    ],
  ] as const)(
    "opens on %s as it was applied",
    async (_name, value, card, check) => {
      predictions.results = [
        {
          id: 12,
          description: "Trishuli damage",
          status: "completed",
          results_ready: true,
          user: { osm_id: 7 },
        },
      ];
      (mapRequestGeoJSONUrl as ReturnType<typeof vi.fn>).mockResolvedValue(
        "https://minio.example.org/12.geojson",
      );
      (fetchFeatureCollection as ReturnType<typeof vi.fn>).mockResolvedValue(
        collection(square({})),
      );
      renderPanel(value as ComponentProps<typeof GeoJSONInputPanel>["value"]);

      expect(screen.getByRole("radio", { name: card })).toHaveAttribute(
        "aria-checked",
        "true",
      );
      await check();
    },
  );

  it("lists the applied map request first, selected, when it is not on a loaded page", async () => {
    predictions.results = [
      {
        id: 12,
        description: "Trishuli damage",
        status: "completed",
        results_ready: true,
        user: { osm_id: 7 },
      },
    ];
    predictions.next = [];
    (mapRequestGeoJSONUrl as ReturnType<typeof vi.fn>).mockResolvedValue(
      "https://minio.example.org/99.geojson",
    );
    (fetchFeatureCollection as ReturnType<typeof vi.fn>).mockResolvedValue(
      collection(square({})),
    );
    renderPanel({ source: "map-request", id: 99, name: "Old Melamchi run" });

    await screen.findByRole("radio", { name: /Trishuli damage/ });
    const requests = screen
      .getAllByRole("radio")
      .filter((radio) => /#\d+/.test(radio.textContent ?? ""));
    expect(requests[0]).toHaveTextContent("Old Melamchi run");
    expect(requests[0]).toHaveAttribute("aria-checked", "true");
    expect(requests[1]).toHaveTextContent("Trishuli damage");
  });

  it("searches the map requests, shows more of them and clears the chosen one", async () => {
    predictions.results = [
      {
        id: 12,
        description: "Trishuli damage",
        status: "completed",
        results_ready: true,
        user: { osm_id: 7 },
      },
    ];
    predictions.next = [
      {
        id: 3,
        description: "Older Banepa request",
        status: "completed",
        results_ready: true,
        user: { osm_id: 7 },
      },
    ];
    (mapRequestGeoJSONUrl as ReturnType<typeof vi.fn>).mockResolvedValue(
      "https://minio.example.org/3.geojson",
    );
    (fetchFeatureCollection as ReturnType<typeof vi.fn>).mockResolvedValue(
      collection(square({})),
    );
    renderPanel({ source: "raw-data" });
    fireEvent.click(screen.getByRole("radio", { name: "My map request" }));
    await screen.findByRole("radio", { name: /Trishuli damage/ });
    expect(screen.queryByText("Older Banepa request")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Show more" }));
    expect(getPredictions).toHaveBeenLastCalledWith(
      undefined,
      "-id",
      7,
      20,
      "completed",
    );
    fireEvent.click(
      await screen.findByRole("radio", { name: /Older Banepa request/ }),
    );
    await screen.findByText("Loaded 1 building from map request #3.");
    expect(apply()).toBeEnabled();

    fireEvent.click(
      screen.getByRole("button", { name: "Clear Older Banepa request" }),
    );
    expect(
      screen.getByRole("radio", { name: /Older Banepa request/ }),
    ).toHaveAttribute("aria-checked", "false");
    expect(apply()).toBeDisabled();

    fireEvent.change(screen.getByPlaceholderText("Search"), {
      target: { value: "Banepa" },
    });
    await waitFor(() =>
      expect(getPredictions).toHaveBeenLastCalledWith(
        "Banepa",
        "-id",
        7,
        0,
        "completed",
      ),
    );
  });
});

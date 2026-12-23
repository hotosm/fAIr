import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { BaseModelStacItem } from "@/features/try-fair/api/stac";
import { ModelPickerContent } from "@/features/try-fair/components/model-picker-modal";
import { useTourStore } from "@/features/try-fair/utils/tour-store";

const params = vi.hoisted(() => ({ mappingMode: "basic" }));
const showErrorToast = vi.hoisted(() => vi.fn());
const auth = vi.hoisted(() => ({ isAuthenticated: true }));
vi.mock("@/app/providers/auth-provider", () => ({
  useAuth: () => ({ isAuthenticated: auth.isAuthenticated }),
}));
const lookup = vi.hoisted(() => ({
  fetching: false,
  error: null as Error | null,
}));
vi.mock("@/utils", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/utils")>()),
  showErrorToast,
}));
vi.mock("@/features/try-fair/hooks/use-try-fair-params", () => ({
  useTryFairParams: () => ({
    mode: "demo",
    mappingMode: params.mappingMode,
    setChooseLocation: vi.fn(),
  }),
}));
vi.mock("@/features/try-fair/hooks/use-imagery-country", () => ({
  useImageryCountry: () => null,
}));
vi.mock("@/features/try-fair/api/features-to-map", () => ({
  useGetFeaturesToMap: () => ({ data: { results: [] } }),
  useGetAPIBaseModelById: (id: string | null, enabled: boolean) => ({
    data:
      id && enabled && !lookup.fetching && !lookup.error
        ? {
            results:
              id === "ffdamage-xbd"
                ? [{ stac_item_id: id, name: "Damage points" }]
                : [],
          }
        : undefined,
    isPending: !(id && enabled) || lookup.fetching,
    error: lookup.error,
  }),
  useGetAPILocalModelById: (id: string | null, enabled: boolean) => ({
    data:
      id && enabled
        ? {
            results:
              id === "local-trees"
                ? [{ stac_item_id: id, name: "Local trees" }]
                : [],
          }
        : undefined,
    isPending: !(id && enabled),
  }),
  usePinnedModelStats: () => ({
    data: new Map(
      (
        [
          ["ffdamage-xbd", 10, 2, 0],
          ["sort-few", 5, 0, 0],
          ["sort-starred", 4, 1, 3],
          ["sort-most", 9, 0, 0],
          ["tie-old", 1, 0, 0, "2026-01-01T00:00:00Z"],
          ["tie-new", 1, 0, 0, "2026-06-01T00:00:00Z"],
        ] as const
      ).map(
        ([id, prediction_runs, map_request_count, star_count, created_at]) => [
          id,
          {
            stac_item_id: id,
            prediction_runs,
            map_request_count,
            star_count,
            created_at,
          },
        ],
      ),
    ),
  }),
}));
vi.mock(
  "@/features/try-fair/components/model-picker/model-details-dialog",
  () => ({
    ModelDetailsDialog: ({
      model,
      source,
      isSelected,
      onUseModel,
    }: {
      model: { name: string } | null;
      source: string;
      isSelected: boolean;
      onUseModel: (model: unknown) => void;
    }) =>
      model ? (
        <div role="dialog">
          {model.name} ({source}){isSelected ? " in use" : ""}
          <button type="button" onClick={() => onUseModel(model)}>
            Use this model
          </button>
        </div>
      ) : null,
  }),
);

afterEach(() => {
  cleanup();
  showErrorToast.mockClear();
  lookup.fetching = false;
  auth.isAuthenticated = true;
  lookup.error = null;
  params.mappingMode = "basic";
});

const sample = (
  id: string,
  keywords: string[],
  category?: string,
): BaseModelStacItem =>
  ({
    id,
    properties: {
      title: id,
      "mlm:name": id,
      keywords,
      providers: [],
      ...(category ? { "fair:category": category } : {}),
    },
  }) as unknown as BaseModelStacItem;

describe("sample card badge", () => {
  it("shows the model's category, not its first keyword", () => {
    render(
      <ModelPickerContent
        selectedModel={null}
        onSelect={vi.fn()}
        models={[sample("nepal-flood", ["nepal", "flood"], "building-damage")]}
        onClearRecentImageries={vi.fn()}
      />,
    );
    expect(screen.getByText("Building damage")).toBeInTheDocument();
    expect(screen.queryByText("Nepal")).not.toBeInTheDocument();
  });

  it("starts the tour for the tab on screen from How it works", () => {
    render(
      <ModelPickerContent
        selectedModel={null}
        onSelect={vi.fn()}
        models={[sample("nepal-flood", ["nepal"], "building-damage")]}
        onClearRecentImageries={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Setup" }));
    fireEvent.click(screen.getByRole("button", { name: "How it works" }));
    expect(useTourStore.getState()).toMatchObject({ step: 0, path: "setup" });
  });

  it("starts the Advanced tour from How it works in Advanced mode", () => {
    params.mappingMode = "advanced";
    render(
      <ModelPickerContent
        selectedModel={null}
        onSelect={vi.fn()}
        models={[sample("nepal-flood", ["nepal"], "building-damage")]}
        onClearRecentImageries={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "How it works" }));
    expect(useTourStore.getState()).toMatchObject({
      step: 0,
      path: "advanced",
    });
  });

  it("falls back to the first keyword when the model has no category", () => {
    render(
      <ModelPickerContent
        selectedModel={null}
        onSelect={vi.fn()}
        models={[sample("local-trees", ["tree", "object-detection"])]}
        onClearRecentImageries={vi.fn()}
      />,
    );
    expect(screen.getByText("Tree")).toBeInTheDocument();
  });
});

describe("sample order", () => {
  it("puts the most-run samples first, then the most-starred", () => {
    render(
      <ModelPickerContent
        selectedModel={null}
        onSelect={vi.fn()}
        models={["sort-few", "sort-starred", "sort-most"].map((id) =>
          sample(id, []),
        )}
        onClearRecentImageries={vi.fn()}
      />,
    );
    expect(
      screen.getAllByText(/^sort-/).map((title) => title.textContent),
    ).toEqual(["sort-most", "sort-starred", "sort-few"]);
  });

  it("puts the newer of two equally run and starred samples first", () => {
    render(
      <ModelPickerContent
        selectedModel={null}
        onSelect={vi.fn()}
        models={["tie-old", "tie-new"].map((id) => sample(id, []))}
        onClearRecentImageries={vi.fn()}
      />,
    );
    expect(
      screen.getAllByText(/^tie-/).map((title) => title.textContent),
    ).toEqual(["tie-new", "tie-old"]);
  });
});

describe("sample card details", () => {
  const damage = sample("ffdamage-xbd", [], "building-damage");
  const trees = sample("local-trees", ["tree"]);
  const renderSamples = (onSelect = vi.fn()) =>
    render(
      <ModelPickerContent
        selectedModel={null}
        onSelect={onSelect}
        models={[damage, trees]}
        onClearRecentImageries={vi.fn()}
        hasProgress={false}
      />,
    );

  it("opens the model details from a sample in Advanced mode", () => {
    params.mappingMode = "advanced";
    renderSamples();
    fireEvent.click(
      screen.getByRole("button", { name: "View details of ffdamage-xbd" }),
    );
    expect(screen.getByRole("dialog")).toHaveTextContent(
      "Damage points (base)",
    );
  });

  it("shows a sample's runs in Advanced mode only", () => {
    params.mappingMode = "advanced";
    renderSamples();
    expect(screen.getByText("12 runs")).toBeInTheDocument();
    cleanup();
    params.mappingMode = "basic";
    renderSamples();
    expect(screen.queryByText("12 runs")).not.toBeInTheDocument();
  });

  it("opens the details of a local model sample", () => {
    params.mappingMode = "advanced";
    renderSamples();
    fireEvent.click(
      screen.getByRole("button", { name: "View details of local-trees" }),
    );
    expect(screen.getByRole("dialog")).toHaveTextContent("Local trees (local)");
  });

  it("uses the sample from its details", () => {
    params.mappingMode = "advanced";
    const onSelect = vi.fn();
    renderSamples(onSelect);
    fireEvent.click(
      screen.getByRole("button", { name: "View details of ffdamage-xbd" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Use this model" }));
    expect(onSelect).toHaveBeenCalledWith(damage);
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("keeps sample cards without details in Basic mode", () => {
    renderSamples();
    expect(
      screen.queryByRole("button", { name: "View details of ffdamage-xbd" }),
    ).toBeNull();
  });

  it("marks the applied sample as in use in its details", () => {
    params.mappingMode = "advanced";
    render(
      <ModelPickerContent
        selectedModel={damage}
        onSelect={vi.fn()}
        models={[damage, trees]}
        onClearRecentImageries={vi.fn()}
      />,
    );
    fireEvent.click(
      screen.getByRole("button", { name: "View details of ffdamage-xbd" }),
    );
    expect(screen.getByRole("dialog")).toHaveTextContent("in use");
  });

  it("tells the user when a sample's details cannot be found", () => {
    params.mappingMode = "advanced";
    render(
      <ModelPickerContent
        selectedModel={null}
        onSelect={vi.fn()}
        models={[sample("unknown-model", [])]}
        onClearRecentImageries={vi.fn()}
      />,
    );
    fireEvent.click(
      screen.getByRole("button", { name: "View details of unknown-model" }),
    );
    expect(showErrorToast).toHaveBeenCalledWith(
      undefined,
      "Details are not available for this model.",
    );
    expect(showErrorToast).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(
      screen.getByRole("button", { name: "View details of unknown-model" }),
    ).toBeEnabled();
  });

  it("waits for the lookup, with the button disabled and no message", () => {
    params.mappingMode = "advanced";
    lookup.fetching = true;
    renderSamples();
    const details = screen.getByRole("button", {
      name: "View details of ffdamage-xbd",
    });
    fireEvent.click(details);
    expect(details).toBeDisabled();
    expect(
      screen.getByRole("button", { name: "View details of local-trees" }),
    ).toBeEnabled();
    expect(showErrorToast).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("reports a failed lookup", () => {
    params.mappingMode = "advanced";
    const error = new Error("offline");
    lookup.error = error;
    renderSamples();
    fireEvent.click(
      screen.getByRole("button", { name: "View details of ffdamage-xbd" }),
    );
    expect(showErrorToast).toHaveBeenCalledWith(
      error,
      "Unable to load the model details. Please try again.",
    );
    expect(showErrorToast).toHaveBeenCalledTimes(1);
  });

  it("keeps sample cards without details for a signed-out visitor", () => {
    params.mappingMode = "advanced";
    auth.isAuthenticated = false;
    renderSamples();
    expect(
      screen.queryByRole("button", { name: "View details of ffdamage-xbd" }),
    ).toBeNull();
  });
});

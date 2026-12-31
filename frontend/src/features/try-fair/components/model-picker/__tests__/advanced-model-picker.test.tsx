import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ComponentProps } from "react";
import { Dialog } from "@/components/ui/dialog";
import { AdvancedModelPickerContent } from "@/features/try-fair/components/model-picker/advanced-model-picker-dialog";

const params = vi.hoisted(() => ({
  selectedModelId: "buildings-1" as string | null,
  modelId: "buildings-1",
  setSelectedModelId: vi.fn(),
}));
vi.mock("@/features/try-fair/hooks/use-try-fair-params", () => ({
  useTryFairParams: () => params,
}));
vi.mock("@/components/ui/dialog", () => ({
  Dialog: ({ children, closeDialog }: ComponentProps<typeof Dialog>) => (
    <div
      role="dialog"
      onKeyDown={(event) => {
        if (event.key === "Escape") closeDialog();
      }}
    >
      {children}
    </div>
  ),
}));
const model = (id: string, isPinned = false, visibility = "public") => ({
  visibility,
  status: "active",
  is_pinned: isPinned,
  id,
  name: id,
  stac_item_id: id,
  star_count: 0,
  stac: { id, properties: { title: id, "fair:category": "buildings" } },
});
const buildings = [
  model("buildings-1", true),
  model("buildings-2", false, "private"),
];
const trees = [model("trees-1", true)];
const localBuildings = [model("local-buildings-1")];
const buildingsDefault = vi.hoisted(() => ({ id: null as string | null }));
const auth = vi.hoisted(() => ({ user: null as { osm_id: number } | null }));
vi.mock("@/app/providers/auth-provider", () => ({ useAuth: () => auth }));
vi.mock("@/features/try-fair/api/features-to-map", () => ({
  useGetAPIBaseModels: () => ({ data: { results: [] }, isPending: false }),
  useGetAPILocalModels: () => ({ data: { results: [] }, isPending: false }),
  useGetFeaturesToMap: () => ({
    data: {
      results: [
        {
          slug: "buildings",
          label: "Buildings",
          default_model: buildingsDefault.id,
        },
        { slug: "trees", label: "Trees" },
        { slug: "other", label: "Other" },
      ],
    },
  }),
  useGetAllAPIBaseModels: (slug: string) => ({
    data: { results: slug === "trees" ? trees : buildings },
    isLoading: false,
    isPending: false,
  }),
  useGetAllAPILocalModels: (slug: string) => ({
    data: { results: slug === "buildings" ? localBuildings : [] },
    isLoading: false,
    isPending: false,
  }),
}));

beforeEach(() => {
  params.selectedModelId = "buildings-1";
  trees[0].is_pinned = true;
  buildings[1].status = "active";
  delete (trees[0].stac.properties as Record<string, unknown>).providers;
  delete (localBuildings[0] as Record<string, unknown>).user;
  delete (localBuildings[0].stac.properties as Record<string, unknown>)
    .providers;
  delete (localBuildings[0].stac as Record<string, unknown>).assets;
  delete (buildings[1].stac.properties as Record<string, unknown>).providers;
  delete (buildings[1] as Record<string, unknown>).user;
  delete (buildings[0] as Record<string, unknown>).user;
  delete (buildings[0] as Record<string, unknown>).created_at;
  delete (buildings[1] as Record<string, unknown>).created_at;
  params.setSelectedModelId.mockClear();
  localStorage.clear();
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  buildingsDefault.id = null;
  buildings[1].star_count = 0;
  auth.user = null;
});

function setup() {
  const onSelect = vi.fn();
  const onFeatureChange = vi.fn();
  const onClose = vi.fn();
  const onViewSample = vi.fn();
  render(
    <AdvancedModelPickerContent
      feature="buildings"
      onSelect={onSelect}
      onFeatureChange={onFeatureChange}
      onClose={onClose}
      onViewSample={onViewSample}
    />,
  );
  return { onSelect, onFeatureChange, onClose, onViewSample };
}

const card = (name: string) =>
  screen.getByRole("button", { name: new RegExp(`^${name}`) });

describe("advanced model picker", () => {
  it("repeats the pager below the list on phones and scrolls back up from it", () => {
    const width = window.innerWidth;
    buildings.push(
      ...Array.from({ length: 10 }, (_, i) => model(`buildings-extra-${i}`)),
    );
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    Object.defineProperty(window, "innerWidth", {
      value: 390,
      configurable: true,
    });
    try {
      setup();
      const nextButtons = screen.getAllByRole("button", { name: "Next page" });
      expect(nextButtons).toHaveLength(2);

      fireEvent.click(nextButtons[1]);

      expect(screen.getAllByText("10-12 of 12")).toHaveLength(2);
      expect(scrollIntoView).toHaveBeenCalledTimes(1);
    } finally {
      buildings.splice(2);
      Object.defineProperty(window, "innerWidth", {
        value: width,
        configurable: true,
      });
    }
  });

  it("marks the first model card for the tour to point at", () => {
    setup();
    const marked = document.querySelectorAll('[data-tour="sample"]');
    expect(marked).toHaveLength(1);
    expect(marked[0]).toContainElement(card("buildings-1"));
  });

  it("opens on the current model and applies nothing by itself", () => {
    const { onSelect, onClose } = setup();
    expect(card("buildings-1")).toHaveAttribute("aria-pressed", "true");
    expect(onSelect).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    expect(params.setSelectedModelId).not.toHaveBeenCalled();
  });

  it("opens on the local models when the model in use is a local model", () => {
    params.selectedModelId = "local-buildings-1";
    setup();
    expect(card("local-buildings-1")).toHaveAttribute("aria-pressed", "true");
  });

  it("does not pick a model when the current one is missing", () => {
    params.selectedModelId = "missing-model";
    const { onSelect } = setup();
    expect(onSelect).not.toHaveBeenCalled();
    expect(card("buildings-1")).toHaveAttribute("aria-pressed", "false");
    expect(card("buildings-2")).toHaveAttribute("aria-pressed", "false");
  });

  it("lists the Other feature", () => {
    setup();
    expect(screen.getByRole("button", { name: "Other" })).toBeInTheDocument();
  });

  it("keeps a feature change inside the picker with no model selected", () => {
    const { onSelect, onFeatureChange, onClose } = setup();
    fireEvent.click(screen.getByRole("button", { name: "Trees" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(card("trees-1")).toHaveAttribute("aria-pressed", "false");
    expect(onSelect).not.toHaveBeenCalled();
    expect(onFeatureChange).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    expect(params.setSelectedModelId).not.toHaveBeenCalled();
  });

  it("returning to the committed feature shows its model again", () => {
    setup();
    fireEvent.click(screen.getByRole("button", { name: "Trees" }));
    fireEvent.click(screen.getByRole("button", { name: "Buildings" }));
    expect(card("buildings-1")).toHaveAttribute("aria-pressed", "true");
  });

  it("ignores a click on the model already in use", () => {
    const { onSelect, onClose } = setup();
    fireEvent.click(card("buildings-1"));
    expect(onSelect).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("shows pinned and unpinned models with a badge only on pinned cards", () => {
    setup();
    const pinnedCard = card("buildings-1");
    const unpinnedCard = card("buildings-2");
    expect(
      within(pinnedCard).getByRole("img", { name: "Pinned" }),
    ).toBeInTheDocument();
    expect(
      within(pinnedCard).getByText(
        "This is a recommended model for mapping buildings.",
      ),
    ).toBeInTheDocument();
    expect(
      within(unpinnedCard).queryByRole("img", { name: "Pinned" }),
    ).not.toBeInTheDocument();
  });

  it("lists the category's default model first", () => {
    buildingsDefault.id = "buildings-2";
    setup();
    const cards = screen.getAllByRole("button", { name: /^buildings-\d/ });
    expect(cards[0]).toBe(card("buildings-2"));
  });

  it.each([
    ["Pinned", ["buildings-1"]],
    ["Private", ["buildings-2"]],
    ["Public", ["buildings-1"]],
  ])("shows only %s models when chosen", (choice, shown) => {
    setup();
    fireEvent.click(screen.getByRole("button", { name: choice }));
    expect(
      screen.getAllByRole("button", { name: /^buildings-\d/ }),
    ).toHaveLength(shown.length);
    expect(card(shown[0])).toBeInTheDocument();
  });

  it("shows only my models when Mine is chosen", () => {
    auth.user = { osm_id: 42 };
    Object.assign(buildings[0], { user: { osm_id: 7, username: "other" } });
    Object.assign(buildings[1], { user: { osm_id: 42, username: "me" } });
    setup();
    fireEvent.click(screen.getByRole("button", { name: "Mine" }));
    expect(screen.getAllByRole("button", { name: /^buildings-\d/ })).toEqual([
      card("buildings-2"),
    ]);
  });

  it("sorts by newest when chosen", () => {
    Object.assign(buildings[0], { created_at: "2026-01-01T00:00:00Z" });
    Object.assign(buildings[1], { created_at: "2026-06-01T00:00:00Z" });
    setup();
    fireEvent.click(screen.getByRole("button", { name: "Newest" }));
    expect(screen.getAllByRole("button", { name: /^buildings-\d/ })[0]).toBe(
      card("buildings-2"),
    );
  });

  it("dates a card only when its model has a date", () => {
    Object.assign(buildings[0], { created_at: "2026-06-01T12:00:00Z" });
    setup();
    expect(
      within(card("buildings-1")).getByText("1 Jun 2026"),
    ).toBeInTheDocument();
    expect(
      within(card("buildings-2")).queryByText(/\d{4}$/),
    ).not.toBeInTheDocument();
  });

  it("sorts by most stars when chosen", () => {
    buildings[1].star_count = 5;
    setup();
    expect(screen.getAllByRole("button", { name: /^buildings-\d/ })[0]).toBe(
      card("buildings-1"),
    );
    fireEvent.click(screen.getByRole("button", { name: "Most stars" }));
    expect(screen.getAllByRole("button", { name: /^buildings-\d/ })[0]).toBe(
      card("buildings-2"),
    );
  });

  it("marks only private models as private, saying who can see them", () => {
    setup();
    const privateCard = card("buildings-2");
    expect(within(privateCard).getByText("Private")).toBeInTheDocument();
    expect(within(privateCard).getByText("Private")).toHaveAttribute(
      "title",
      "Only the owner and admins can see this.",
    );
    expect(
      within(card("buildings-1")).queryByText("Private"),
    ).not.toBeInTheDocument();
  });

  it("marks an archived private model only as archived", () => {
    buildings[1].status = "archived";
    setup();
    expect(
      within(card("buildings-2")).getByText("Archived"),
    ).toBeInTheDocument();
    expect(
      within(card("buildings-2")).queryByText("Private"),
    ).not.toBeInTheDocument();
    expect(
      within(card("buildings-1")).queryByText("Archived"),
    ).not.toBeInTheDocument();
  });

  it.each([
    ["a model", false],
    ["a feature and model", true],
  ])("applies %s straight away and closes", (_, changeFeature) => {
    const { onSelect, onFeatureChange, onClose } = setup();
    if (changeFeature) {
      fireEvent.click(screen.getByRole("button", { name: "Trees" }));
    }
    const expected = changeFeature ? trees[0] : buildings[1];
    fireEvent.click(card(expected.id));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(onSelect).toHaveBeenCalledExactlyOnceWith(expected.stac);
    expect(params.setSelectedModelId).toHaveBeenCalledWith(
      expected.stac_item_id,
    );
    if (changeFeature) expect(onFeatureChange).toHaveBeenCalledWith("trees");
    else expect(onFeatureChange).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("shows who made each model on its card", () => {
    Object.assign(trees[0].stac.properties, {
      providers: [
        { name: "Facebook Research", roles: ["licensor"] },
        { name: "HOTOSM", roles: ["producer"] },
      ],
    });
    setup();
    fireEvent.click(screen.getByRole("button", { name: "Trees" }));
    expect(screen.getByText(/by HOTOSM/)).toBeInTheDocument();
    expect(screen.queryByText(/Facebook Research/)).not.toBeInTheDocument();
  });

  it("names the publisher of a model without a producer", () => {
    Object.assign(localBuildings[0], {
      user: { osm_id: 1, username: "mapper" },
    });
    params.selectedModelId = "local-buildings-1";
    setup();
    expect(screen.getByText(/by mapper/)).toBeInTheDocument();
  });

  it("names a publisher who is the only producer once", () => {
    Object.assign(localBuildings[0], {
      user: { osm_id: 1, username: "mapper" },
    });
    Object.assign(localBuildings[0].stac, { assets: {} });
    Object.assign(localBuildings[0].stac.properties, {
      providers: [{ name: "mapper", roles: ["producer"] }],
    });
    params.selectedModelId = "local-buildings-1";
    setup();
    fireEvent.click(
      screen.getByRole("button", { name: "View details of local-buildings-1" }),
    );
    const details = screen.getByRole("dialog");
    const byline = within(details).getByText(
      (_, element) => element?.textContent === "by mapper",
    );
    expect(byline.parentElement).toHaveTextContent("(0)");
    expect(byline.parentElement).not.toHaveTextContent("local-buildings-1");
    expect(details).not.toHaveTextContent("Published by");
  });

  it("opens a model's details and can use the model from there", () => {
    Object.assign(buildings[1].stac.properties, {
      providers: [
        { name: "Facebook Research", roles: ["licensor"] },
        {
          name: "HOTOSM",
          roles: ["producer", "host"],
          url: "https://www.hotosm.org",
        },
      ],
    });
    Object.assign(buildings[1], { user: { osm_id: 1, username: "kshitij" } });
    const { onSelect, onClose } = setup();
    fireEvent.click(
      screen.getByRole("button", { name: "View details of buildings-2" }),
    );
    // Opening details doesn't select the model.
    expect(onSelect).not.toHaveBeenCalled();
    const details = screen.getByRole("dialog");
    expect(details).toHaveTextContent("buildings-2");
    expect(details).toHaveTextContent("Base model");
    // Only the provider with the producer role, linked to its site.
    expect(screen.getByRole("link", { name: "HOTOSM" })).toHaveAttribute(
      "href",
      "https://www.hotosm.org",
    );
    expect(details).not.toHaveTextContent("Facebook Research");
    expect(details).toHaveTextContent("by HOTOSM");
    expect(details).not.toHaveTextContent("Producer");
    expect(details).toHaveTextContent("Published by");
    expect(details).toHaveTextContent("kshitij");

    fireEvent.click(screen.getByRole("button", { name: "Use this model" }));
    expect(onSelect).toHaveBeenCalledExactlyOnceWith(buildings[1].stac);
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("opens the sample area of a model from another feature", () => {
    const trees1 = trees[0].stac.properties as Record<string, unknown>;
    trees1["fair:preview"] = { center: [85.1, 27.9], place: { name: "Bidur" } };
    const { onSelect, onFeatureChange, onClose, onViewSample } = setup();
    fireEvent.click(screen.getByRole("button", { name: "Trees" }));
    fireEvent.click(
      screen.getByRole("button", { name: "View details of trees-1" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "View sample" }));
    delete trees1["fair:preview"];
    expect(onViewSample).toHaveBeenCalledExactlyOnceWith(trees[0].stac);
    expect(onFeatureChange).toHaveBeenCalledExactlyOnceWith("trees");
    expect(onClose).toHaveBeenCalledOnce();
    expect(onSelect).not.toHaveBeenCalled();
    expect(
      screen.queryByRole("button", { name: "View sample" }),
    ).not.toBeInTheDocument();
  });

  it("marks the model already in use instead of offering it again", () => {
    setup();
    fireEvent.click(
      screen.getByRole("button", { name: "View details of buildings-1" }),
    );
    expect(screen.getByRole("button", { name: "In use" })).toBeDisabled();
  });
});

describe("advanced model picker help", () => {
  it("explains base and local models next to the Models label", () => {
    setup();
    const tip = screen.getByRole("button", {
      name: "About base and local models",
    });
    expect(tip.closest("p")).toHaveTextContent(/^Models/);
    expect(tip.closest("sl-tooltip")).toHaveTextContent(
      "A base model does one task in many places. A local model is a base model trained further on labels from one area.",
    );
  });
});

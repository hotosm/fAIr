import { cleanup, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ModelDetailsDialog,
  stacBrowserItemUrl,
} from "@/features/try-fair/components/model-picker/model-details-dialog";
import type { APIBaseModelItem } from "@/features/try-fair/types/data-types";

const browser = vi.hoisted(() => ({ url: "" }));

vi.mock("@/config", async (importOriginal) => {
  const config = await importOriginal<Record<string, unknown>>();
  return {
    ...config,
    get STAC_BROWSER_URL() {
      return browser.url;
    },
  };
});

vi.mock("@/components/ui/dialog", () => ({
  Dialog: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));

afterEach(cleanup);

const model = {
  stac_item_id: "freetown-trees-v3",
  name: "Freetown trees",
  category: "trees",
  is_pinned: false,
  visibility: "public",
  star_count: 0,
  stac: {
    id: "freetown-trees-v3",
    links: [],
    assets: {},
    properties: {
      title: "Freetown trees",
      description: "Tree crowns.",
      keywords: [],
    },
  },
} as unknown as APIBaseModelItem;

const renderDialog = () =>
  render(
    <ModelDetailsDialog
      model={model}
      source="local"
      isSelected={false}
      onClose={vi.fn()}
      onUseModel={vi.fn()}
    />,
  );

describe("View in STAC Browser", () => {
  it("links to the model's item in its collection", () => {
    browser.url = "https://stac.ai.hotosm.org/browser/";
    renderDialog();

    expect(
      screen.getByRole("link", { name: /view in stac browser/i }),
    ).toHaveAttribute(
      "href",
      "https://stac.ai.hotosm.org/browser/collections/local-models/items/freetown-trees-v3",
    );
  });

  it("is hidden when no STAC Browser is configured", () => {
    browser.url = "";
    renderDialog();

    expect(
      screen.queryByRole("link", { name: /view in stac browser/i }),
    ).toBeNull();
  });

  it("adds the missing slash after the browser URL", () => {
    expect(
      stacBrowserItemUrl("http://localhost:8083/browser", "base", "rfdetr-n"),
    ).toBe(
      "http://localhost:8083/browser/collections/base-models/items/rfdetr-n",
    );
  });
});

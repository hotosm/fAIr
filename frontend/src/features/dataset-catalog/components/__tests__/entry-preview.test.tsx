import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { EntryPreview } from "@/features/dataset-catalog/components/entry-preview";
import type { CatalogEntry } from "@/features/dataset-catalog/types";
import { getPreview } from "@/features/dataset-catalog/utils/preview-renderer";

vi.mock("@/features/dataset-catalog/utils/preview-renderer", () => ({
  getPreview: vi.fn(() => Promise.resolve("blob:drawn")),
}));

afterEach(cleanup);

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(private show: (boxes: object[]) => void) {}
      observe = () => this.show([{ isIntersecting: true }]);
      disconnect = () => undefined;
    },
  );
});

const show = (entry: Partial<CatalogEntry>) =>
  render(
    <EntryPreview
      entry={{ kind: "training", id: 1, ...entry } as CatalogEntry}
    />,
  ).container.firstElementChild!;

it("shows the saved picture without drawing one", () => {
  const box = show({ thumbnailUrl: "https://files.example/thumbnail.webp" });
  const picture = screen.getByRole("presentation");

  expect(picture).toHaveAttribute(
    "src",
    "https://files.example/thumbnail.webp",
  );
  expect(getPreview).not.toHaveBeenCalled();
  expect(box).toHaveClass("animate-pulse");
  fireEvent.load(picture);
  expect(box).not.toHaveClass("animate-pulse");
});

it("draws the picture of a dataset that has none saved", async () => {
  show({});

  await waitFor(() =>
    expect(screen.getByRole("presentation")).toHaveAttribute(
      "src",
      "blob:drawn",
    ),
  );
});

it("says so when the saved picture can't be loaded", () => {
  show({ thumbnailUrl: "https://files.example/gone.webp" });
  fireEvent.error(screen.getByRole("presentation"));

  expect(screen.getByText("Preview not available")).toBeInTheDocument();
});

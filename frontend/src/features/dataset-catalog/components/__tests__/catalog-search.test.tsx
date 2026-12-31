import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { CatalogSearch } from "@/features/dataset-catalog/components/catalog-search";

vi.mock("@/features/dataset-catalog/api/catalog", () => ({
  useHashtags: () => ({
    data: [
      { tag: "#openmappinggurus", count: 51 },
      { tag: "#fairswipe", count: 21 },
    ],
  }),
}));
const stubTouch = (isTouch: boolean) =>
  vi.stubGlobal("matchMedia", () => ({ matches: isTouch }));
beforeEach(() => stubTouch(false));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const onChange = vi.fn();
const Search = ({ initial }: { initial: string }) => {
  const [search, setSearch] = useState(initial);
  onChange.mockImplementation(setSearch);
  return (
    <CatalogSearch
      kind="training"
      search={search}
      feature={null}
      ownerFilter={{}}
      onChange={onChange}
    />
  );
};
const renderSearch = (initial = "") => {
  render(<Search initial={initial} />);
  const input = screen.getByRole("combobox");
  fireEvent.focus(input);
  return {
    input,
    type: (value: string) => fireEvent.change(input, { target: { value } }),
    press: (key: string) => fireEvent.keyDown(input, { key }),
  };
};
const pills = () =>
  screen
    .queryAllByRole("button", { name: /^Remove / })
    .map((button) => button.getAttribute("aria-label")!.slice(7));

it.each([
  ["a hashtag", "#fairswipe", "#fairswipe"],
  ["a hashtag nobody used", "#newtag", "#newtag"],
  ["a known hashtag without its #", "openmappinggurus", "#openmappinggurus"],
  ["the start of a hashtag", "#openm", "#openmappinggurus"],
])("turns %s into a pill on Enter", (_, typed, tag) => {
  const { input, type, press } = renderSearch();
  type(typed);
  expect(pills()).toEqual([]);
  press("Enter");
  expect(pills()).toEqual([tag]);
  expect(input).toHaveValue("");
  expect(onChange).toHaveBeenLastCalledWith(tag);
});

it("searches a name while it is typed and leaves it as text on Enter", () => {
  const { input, type, press } = renderSearch();
  type("open water ");
  expect(onChange).toHaveBeenLastCalledWith("open water");
  expect(input).toHaveValue("open water ");
  press("Enter");
  expect(pills()).toEqual([]);
  expect(onChange).toHaveBeenLastCalledWith("open water");
});

it("does not search an unfinished hashtag", () => {
  const { type } = renderSearch();
  type("roofs #");
  expect(onChange).toHaveBeenLastCalledWith("roofs");
  type("roofs #fair");
  expect(onChange).toHaveBeenLastCalledWith("roofs");
});

it("adds a suggestion next to the pills and the name, and suggests it no more", () => {
  const { type } = renderSearch("#fairswipe roofs");
  expect(pills()).toEqual(["#fairswipe"]);
  type("roofs open");
  fireEvent.click(screen.getByRole("option", { name: /openmappinggurus/ }));
  expect(onChange).toHaveBeenLastCalledWith(
    "#fairswipe #openmappinggurus roofs",
  );
  type("roofs ");
  expect(screen.queryAllByRole("option")).toEqual([]);
});

it("removes a pill with its button, and the last one with Backspace", () => {
  const { press } = renderSearch("#one #two #three");
  fireEvent.click(screen.getByRole("button", { name: "Remove #two" }));
  expect(pills()).toEqual(["#one", "#three"]);
  press("Backspace");
  expect(pills()).toEqual(["#one"]);
});

it("keeps a hashtag that is only part of a known one", () => {
  const { type, press } = renderSearch();
  type("#swipe");
  press("Enter");
  expect(pills()).toEqual(["#swipe"]);
});

it("picks a suggestion with the arrow keys, and opens the list again with them", () => {
  const { press } = renderSearch();
  press("Escape");
  expect(screen.queryByRole("listbox")).toBeNull();
  // The key opens the list and leaves the caret where it is.
  expect(press("ArrowDown")).toBe(false);
  expect(screen.getByRole("listbox")).toBeInTheDocument();
  press("ArrowDown");
  press("ArrowDown");
  press("Enter");
  expect(pills()).toEqual(["#fairswipe"]);
});

it("follows the URL when it changes elsewhere", () => {
  renderSearch("roofs");
  act(() => onChange("#fairswipe"));
  expect(screen.getByRole("combobox")).toHaveValue("");
  expect(screen.getByPlaceholderText("Name or #tag")).toBeInTheDocument();
  expect(pills()).toEqual(["#fairswipe"]);
});

it.each([
  ["a touch screen", true],
  ["a mouse", false],
])("keeps the list closed after a pill is removed, with %s", (_, isTouch) => {
  stubTouch(isTouch);
  const { input } = renderSearch("#one");
  fireEvent.blur(input);
  fireEvent.click(screen.getByRole("button", { name: "Remove #one" }));
  expect(pills()).toEqual([]);
  expect(document.activeElement === input).toBe(!isTouch);
  expect(screen.queryByRole("listbox")).toBeNull();
});

it("leaves the Enter that confirms a word in an input method alone", () => {
  const { input, type } = renderSearch();
  type("#fairswipe");
  fireEvent.keyDown(input, { key: "Enter", isComposing: true });
  expect(pills()).toEqual([]);
});

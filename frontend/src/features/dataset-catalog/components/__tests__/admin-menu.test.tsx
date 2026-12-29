import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { AdminMenu } from "@/features/dataset-catalog/components/admin-menu";
import type { CatalogEntry } from "@/features/dataset-catalog/types";

const pin = vi.hoisted(() => vi.fn());
const publish = vi.hoisted(() => vi.fn());
const close = vi.hoisted(() => vi.fn());
vi.mock("@/features/dataset-catalog/api/catalog", () => ({
  usePin: () => ({ mutate: pin }),
  usePublishToHuggingFace: () => ({ mutate: publish }),
}));
vi.mock("@/utils", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/utils")>()),
  showSuccessToast: vi.fn(),
}));
vi.mock("@/components/ui/form", () => ({
  Switch: ({
    checked,
    handleSwitchChange,
  }: {
    checked: boolean;
    handleSwitchChange: (event: unknown) => void;
  }) => (
    <input type="checkbox" checked={checked} onChange={handleSwitchChange} />
  ),
}));
vi.mock("@/features/dataset-catalog/components/license-select", () => ({
  LicenseSelect: ({ onChange }: { onChange: (license: string) => void }) => (
    <button onClick={() => onChange("CC-BY-4.0")}>Choose CC BY 4.0</button>
  ),
}));
vi.mock("@/features/dataset-catalog/components/publish-box", () => ({
  PublishDatasetDialog: ({
    isOpened,
    onClose: _,
    ...props
  }: {
    isOpened: boolean;
    onClose: () => void;
  }) => isOpened && <div role="dialog">{JSON.stringify(props)}</div>,
}));
vi.mock("@/features/dataset-catalog/components/detail-parts", () => ({
  HeaderMenu: ({ children }: { children: (close: () => void) => ReactNode }) =>
    children(close),
}));

const DATASET = { kind: "training", id: 42, isPinned: false } as CatalogEntry;
const publishButton = () =>
  screen.queryByRole("button", { name: "Publish to Hugging Face" });

beforeEach(() => vi.clearAllMocks());
afterEach(cleanup);

it("publishes without a license when the imagery has one, then closes", () => {
  render(<AdminMenu entry={DATASET} />);
  fireEvent.click(publishButton()!);
  const [terms, { onSuccess }] = publish.mock.calls[0];
  expect(terms).toEqual({});
  expect(close).not.toHaveBeenCalled();
  onSuccess();
  expect(close).toHaveBeenCalledOnce();
});

it("asks for the imagery license when it is unknown", () => {
  render(<AdminMenu entry={DATASET} needsImageryLicense />);
  expect(publishButton()).toBeDisabled();
  fireEvent.click(screen.getByText("Choose CC BY 4.0"));
  fireEvent.click(publishButton()!);
  expect(publish.mock.calls[0][0]).toEqual({ imagery_license: "CC-BY-4.0" });
});

it("waits for the imagery license to load", () => {
  render(<AdminMenu entry={DATASET} isLoadingLicense />);
  expect(publishButton()).toBeDisabled();
});

it.each([
  ["Publish to Datasets", true],
  ["Unpublish", false],
])("opens the publish dialog from %s", (name, isPrivate) => {
  const entry = { ...DATASET, isPrivate };
  render(<AdminMenu entry={entry} needsImageryLicense />);
  expect(screen.queryByRole("dialog")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name }));
  expect(close).toHaveBeenCalledOnce();
  expect(screen.getByRole("dialog")).toHaveTextContent(
    JSON.stringify({
      dataset: entry,
      needsImageryLicense: true,
      isLoadingLicense: false,
    }),
  );
});

it("does not offer Hugging Face for a before and after dataset", () => {
  const entry = { ...DATASET, beforeImageryUrl: "https://tiles.example/{z}" };
  render(<AdminMenu entry={entry} />);
  expect(publishButton()).toBeNull();
  expect(screen.getByRole("button", { name: "Unpublish" })).toBeInTheDocument();
});

it("offers only the pin for a prediction", () => {
  render(<AdminMenu entry={{ ...DATASET, kind: "predictions" }} />);
  expect(screen.queryByRole("button")).toBeNull();
  expect(screen.getByRole("checkbox")).toBeInTheDocument();
});

it("shows the saved state again when pinning fails", () => {
  render(<AdminMenu entry={DATASET} />);
  fireEvent.click(screen.getByRole("checkbox"));
  const [isPinned, { onError }] = pin.mock.calls[0];
  expect(isPinned).toBe(true);

  const toggle = screen.getByRole<HTMLInputElement>("checkbox");
  toggle.checked = true;
  onError();
  expect(toggle.checked).toBe(false);
});

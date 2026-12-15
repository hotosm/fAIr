import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ShareProjectModal } from "../share-project-modal";

const copyToClipboard = vi.fn();

vi.mock("@/hooks/use-clipboard", () => ({
  default: () => ({ copyToClipboard, isCopied: false }),
}));

vi.mock("@/components/ui/dialog/dialog", () => ({
  default: ({
    isOpened,
    children,
  }: {
    isOpened: boolean;
    children: React.ReactNode;
  }) => (isOpened ? <div>{children}</div> : null),
}));

describe("ShareProjectModal", () => {
  beforeEach(() => copyToClipboard.mockClear());
  afterEach(cleanup);

  it("shares a protected project through the public Try fAIr route", () => {
    const search =
      "?model=tree-model&mode=imagery&params=%7B%22simplify_m%22%3A0.9626%7D";
    window.history.replaceState(null, "", `/try-fair/42${search}#map`);
    render(
      <MemoryRouter initialEntries={[`/try-fair/42${search}#map`]}>
        <ShareProjectModal isOpened closeDialog={vi.fn()} />
      </MemoryRouter>,
    );

    expect(
      screen.getByText(
        /\/try-fair\?model=tree-model&mode=imagery&params=.*#map$/,
      ),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByText("Copy link").closest("sl-button")!);

    expect(copyToClipboard).toHaveBeenCalledWith(
      `${window.location.origin}/try-fair${search}#map`,
    );
  });

  it("keeps the public Try fAIr URL unchanged", () => {
    window.history.replaceState(null, "", "/try-fair?model=building-model");
    render(
      <MemoryRouter initialEntries={["/try-fair?model=building-model"]}>
        <ShareProjectModal isOpened closeDialog={vi.fn()} />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByText("Copy link").closest("sl-button")!);

    expect(copyToClipboard).toHaveBeenCalledWith(
      `${window.location.origin}/try-fair?model=building-model`,
    );
  });

  it("copies the address bar URL after a shallow URL update", () => {
    const current =
      "/try-fair?mappingMode=advanced&model=building-model&area=-13.237495,8.475428";
    window.history.replaceState(null, "", current);
    render(
      <MemoryRouter initialEntries={["/try-fair?mappingMode=advanced"]}>
        <ShareProjectModal isOpened closeDialog={vi.fn()} />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByText("Copy link").closest("sl-button")!);

    expect(copyToClipboard).toHaveBeenCalledWith(
      `${window.location.origin}${current}`,
    );
  });
});

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import {
  ArchivedBadge,
  PinnedMark,
  PrivateBadge,
} from "@/components/shared/state-badges";

afterEach(cleanup);

describe("state badges", () => {
  it("names the pin for screen readers", () => {
    render(<PinnedMark />);
    expect(screen.getByRole("img", { name: "Pinned" })).toBeInTheDocument();
  });

  it("says who can see private and archived items", () => {
    render(
      <>
        <PrivateBadge />
        <ArchivedBadge />
      </>,
    );
    expect(screen.getByText("Private")).toHaveAttribute(
      "title",
      "Only the owner and admins can see this.",
    );
    expect(screen.getByText("Archived")).toHaveAttribute(
      "title",
      "Archived. Only the owner and admins can see this.",
    );
  });

  it("draws Archived differently from Private", () => {
    render(
      <>
        <PrivateBadge />
        <ArchivedBadge />
      </>,
    );
    expect(screen.getByText("Archived")).toHaveClass("bg-light-gray");
    expect(screen.getByText("Private")).not.toHaveClass("bg-light-gray");
  });
});

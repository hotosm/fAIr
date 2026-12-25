import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { NavBarLinks } from "@/components/layouts/navbar/navbar-links";

describe("NavBarLinks", () => {
  it("links every visitor to Start Mapping first", () => {
    render(
      <MemoryRouter initialEntries={["/"]}>
        <NavBarLinks className="" />
      </MemoryRouter>,
    );

    const links = screen.getAllByRole("link");
    expect(links[0]).toHaveTextContent("Start Mapping");
    expect(links[0]).toHaveAttribute("href", "/try-fair");
  });
});

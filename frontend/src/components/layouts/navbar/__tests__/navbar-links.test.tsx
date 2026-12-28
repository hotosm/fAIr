import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";
import { NavBarLinks } from "@/components/layouts/navbar/navbar-links";
import styles from "@/components/layouts/navbar/navbar.module.css";

afterEach(cleanup);

describe("NavBarLinks", () => {
  it.each([
    ["/datasets", true],
    ["/datasets/predictions/21", true],
    ["/profile/datasets", false],
  ])("on %s, marks Datasets as the current page: %s", (path, current) => {
    render(
      <MemoryRouter initialEntries={[path]}>
        <NavBarLinks className="" />
      </MemoryRouter>,
    );
    const item = screen.getByText("Datasets").closest("li");
    expect(item?.classList.contains(styles.activeLink)).toBe(current);
  });
});

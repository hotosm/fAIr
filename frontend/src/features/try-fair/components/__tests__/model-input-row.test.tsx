import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ModelInputRow } from "@/features/try-fair/components/model-input-row";

describe("ModelInputRow", () => {
  it("shows only the title when nothing is chosen", () => {
    render(
      <ModelInputRow
        summary={{ title: "Select imagery", subtext: "", thumbnails: [] }}
      />,
    );
    const row = screen.getByRole("button");
    expect(row).toHaveTextContent(/^Select imagery$/);
    expect(row.querySelectorAll("span.truncate")).toHaveLength(1);
  });

  it("shows the subtext under the title", () => {
    render(
      <ModelInputRow
        summary={{
          title: "Vantor WorldView-2",
          subtext: "+ before imagery",
          thumbnails: [],
        }}
      />,
    );
    expect(screen.getByText("+ before imagery")).toBeInTheDocument();
  });
});

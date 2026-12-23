import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import {
  ModelInputRow,
  tileThumbnailUrl,
} from "@/features/try-fair/components/model-input-row";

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

describe("tileThumbnailUrl", () => {
  it("loads a HOT catalog thumbnail from the cached host", () => {
    expect(
      tileThumbnailUrl(
        "https://api.imagery.hotosm.org/raster/collections/openaerialmap/items/6a9f/tiles/WebMercatorQuad/{z}/{x}/{y}?assets=visual",
        [-13.24, 8.47, -13.23, 8.48],
        18,
      ),
    ).toMatch(
      /^https:\/\/tiles\.imagery\.hotosm\.org\/raster\/.+\/18\/\d+\/\d+\?assets=visual&nodata=0$/,
    );
  });
});

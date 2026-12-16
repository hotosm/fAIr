import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { Map } from "maplibre-gl";
import { ZoomControls } from "@/components/map/controls/zoom-control";
import { FitToBounds } from "@/components/map/controls/fit-to-bounds-control";

const map = {
  getMaxZoom: () => 22,
  getMinZoom: () => 0,
} as unknown as Map;

describe("icon-only map controls", () => {
  afterEach(cleanup);

  it("names the zoom buttons", () => {
    render(<ZoomControls map={map} />);
    expect(screen.getByRole("button", { name: "Zoom In" })).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Zoom Out" }),
    ).toBeInTheDocument();
  });

  it("names the fit button after its tooltip", () => {
    render(
      <FitToBounds
        map={map}
        bounds={null}
        tooltipContent="Zoom to grid bounds"
      />,
    );
    expect(
      screen.getByRole("button", { name: "Zoom to grid bounds" }),
    ).toBeInTheDocument();
  });
});

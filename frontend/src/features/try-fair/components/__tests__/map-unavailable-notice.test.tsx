import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MapUnavailableNotice } from "@/features/try-fair/components/map-unavailable-notice";

afterEach(cleanup);

describe("MapUnavailableNotice", () => {
  it("explains that Map is off and points to the model picker", () => {
    const onOpenModelPicker = vi.fn();
    render(
      <MapUnavailableNotice
        featureLabel="buildings"
        onOpenModelPicker={onOpenModelPicker}
      />,
    );
    const notice = screen.getByRole("status");
    expect(notice).toHaveTextContent(
      "A model for buildings isn't available yet",
    );
    expect(notice).toHaveTextContent("Map is turned off");

    fireEvent.click(screen.getByRole("button", { name: "Open model picker" }));
    expect(onOpenModelPicker).toHaveBeenCalledOnce();
  });

  it("names the feature when it has no model", () => {
    render(<MapUnavailableNotice featureLabel="solar panels" />);
    expect(screen.getByRole("status")).toHaveTextContent(
      "A model for solar panels isn't available yet",
    );
    expect(
      screen.queryByRole("button", { name: "Open model picker" }),
    ).not.toBeInTheDocument();
  });

  it.each([
    [
      false,
      false,
      "Choose another feature, or log in and switch to Advanced to use any model.",
    ],
    [
      true,
      false,
      "Choose another feature, or switch to Advanced to use any model.",
    ],
    [true, true, "Choose another feature or another model."],
  ])(
    "gives a way out (signed in: %s, Advanced: %s)",
    (signedIn, advanced, line) => {
      render(
        <MapUnavailableNotice
          featureLabel="roads"
          isAuthenticated={signedIn}
          isAdvancedMode={advanced}
        />,
      );
      expect(screen.getByRole("status")).toHaveTextContent(
        `Map is turned off. ${line}`,
      );
    },
  );
});

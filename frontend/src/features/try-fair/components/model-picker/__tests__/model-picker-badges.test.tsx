import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { MapIcon } from "@/components/ui/icons";
import { BuildingDamageIcon } from "@/components/ui/icons/building-damage-icon";
import { CategoryIcon } from "@/components/ui/icons/category-icon";
import { SolidWasteIcon } from "@/components/ui/icons/solid-waste-icon";
import { SportsPitchIcon } from "@/components/ui/icons/sports-pitch-icon";
import { WaterTankIcon } from "@/components/ui/icons/water-tank-icon";
import { RoadsIcon } from "@/components/ui/icons/roads-icon";
import { SolarPanelIcon } from "@/components/ui/icons/solar-panel-icon";
import { TreesIcon } from "@/components/ui/icons/trees-icon";
import { ExperimentalModelBadge, getFeatureIcon } from "../model-picker-badges";

describe("getFeatureIcon", () => {
  it("normalizes category casing and separators", () => {
    expect(getFeatureIcon("Trees")).toBe(TreesIcon);
    expect(getFeatureIcon("ROAD")).toBe(RoadsIcon);
    expect(getFeatureIcon("solar_panels")).toBe(SolarPanelIcon);
  });

  it("gives each model category its own icon", () => {
    expect(getFeatureIcon("building-damage")).toBe(BuildingDamageIcon);
    expect(getFeatureIcon("solid-waste")).toBe(SolidWasteIcon);
    expect(getFeatureIcon("sports-pitches")).toBe(SportsPitchIcon);
    expect(getFeatureIcon("Water tank")).toBe(WaterTankIcon);
  });

  it("uses a generic icon, not buildings, for an unknown category", () => {
    expect(getFeatureIcon("unknown-category")).toBe(CategoryIcon);
  });

  it("uses the supplied fallback for an unknown category", () => {
    expect(getFeatureIcon("unknown-category", MapIcon)).toBe(MapIcon);
  });
});

afterEach(cleanup);

describe("ExperimentalModelBadge", () => {
  afterEach(cleanup);

  it("says what experimental means", () => {
    render(<ExperimentalModelBadge category="building-damage" />);
    expect(
      screen.getByText("Experimental").closest("sl-tooltip"),
    ).toHaveTextContent(
      "Still being tested. Check the results before you use them.",
    );
  });
  it("can be reached by keyboard where it is not inside a button", () => {
    render(<ExperimentalModelBadge category="building-damage" focusable />);
    expect(screen.getByText("Experimental")).toHaveAttribute("tabindex", "0");
    cleanup();
    render(<ExperimentalModelBadge category="building-damage" />);
    expect(screen.getByText("Experimental")).not.toHaveAttribute("tabindex");
  });
});

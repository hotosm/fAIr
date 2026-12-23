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
import {
  ArchivedModelBadge,
  ExperimentalModelBadge,
  getFeatureIcon,
  PrivateModelBadge,
} from "../model-picker-badges";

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

describe("PrivateModelBadge", () => {
  it("labels a private model", () => {
    render(<PrivateModelBadge visibility="private" />);
    expect(screen.getByText("Private")).toBeInTheDocument();
  });

  it("shows nothing for a public model", () => {
    render(<PrivateModelBadge visibility="public" />);
    expect(screen.queryByText("Private")).not.toBeInTheDocument();
  });
});

describe("ArchivedModelBadge", () => {
  it("labels an archived model and says who can see it", () => {
    render(<ArchivedModelBadge status="archived" />);
    expect(screen.getByText("Archived")).toHaveAttribute(
      "title",
      "This model is archived. Only its owner and admins can see it.",
    );
  });

  it("looks different from the Private badge", () => {
    render(
      <>
        <ArchivedModelBadge status="archived" />
        <PrivateModelBadge visibility="private" />
      </>,
    );
    expect(screen.getByText("Archived")).toHaveClass("bg-light-gray");
    expect(screen.getByText("Private")).not.toHaveClass("bg-light-gray");
  });

  it("shows nothing for an active model", () => {
    render(<ArchivedModelBadge status="active" />);
    expect(screen.queryByText("Archived")).not.toBeInTheDocument();
  });
});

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

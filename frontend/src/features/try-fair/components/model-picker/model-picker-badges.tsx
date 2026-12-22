import { BuildingDamageIcon } from "@/components/ui/icons/building-damage-icon";
import { BuildingIcon } from "@/components/ui/icons/buildings-icon";
import { CategoryIcon } from "@/components/ui/icons/category-icon";
import { ParkingIcon } from "@/components/ui/icons/parking-icon";
import { RoadsIcon } from "@/components/ui/icons/roads-icon";
import { SolarPanelIcon } from "@/components/ui/icons/solar-panel-icon";
import { SolidWasteIcon } from "@/components/ui/icons/solid-waste-icon";
import { SportsPitchIcon } from "@/components/ui/icons/sports-pitch-icon";
import { SwimmingPoolIcon } from "@/components/ui/icons/swimming-pool-icon";
import { TreesIcon } from "@/components/ui/icons/trees-icon";
import { WaterTankIcon } from "@/components/ui/icons/water-tank-icon";
import {
  featureDisplayName,
  flagEmoji,
} from "@/features/try-fair/utils/common";
import { IconProps } from "@/types";

import { ToolTip } from "@/components/ui/tooltip";
import { cn } from "@/utils";

const FEATURE_ICONS: Record<string, React.FC<IconProps>> = {
  building: BuildingIcon,
  buildings: BuildingIcon,
  "building-damage": BuildingDamageIcon,
  tree: TreesIcon,
  trees: TreesIcon,
  "swimming-pool": SwimmingPoolIcon,
  "swimming-pools": SwimmingPoolIcon,
  parking: ParkingIcon,
  road: RoadsIcon,
  roads: RoadsIcon,
  "solar-panel": SolarPanelIcon,
  "solar-panels": SolarPanelIcon,
  "solid-waste": SolidWasteIcon,
  pitch: SportsPitchIcon,
  "sports-pitch": SportsPitchIcon,
  "sports-pitches": SportsPitchIcon,
  "water-tank": WaterTankIcon,
  "water-tanks": WaterTankIcon,
};

const normalizeFeatureSlug = (slug: string) =>
  slug
    .trim()
    .toLowerCase()
    .replace(/[\s_]+/g, "-");

export const getFeatureIcon = (
  slug: string,
  fallback: React.FC<IconProps> = CategoryIcon,
): React.FC<IconProps> => FEATURE_ICONS[normalizeFeatureSlug(slug)] ?? fallback;

/** Experimental models (building damage for now) get a badge, keep the map
 * legend and have no feedback (Results card, marking). */
export const isExperimentalCategory = (category: string | undefined) =>
  category === "building-damage";

export const ExperimentalModelBadge = ({
  category,
  focusable = false,
}: {
  category: string | undefined;
  /** Lets the keyboard open the tip; leave off inside a button. */
  focusable?: boolean;
}) => {
  if (!isExperimentalCategory(category)) return null;

  return (
    <ToolTip content="Still being tested. Check the results before you use them.">
      <span
        tabIndex={focusable ? 0 : undefined}
        className="inline-flex shrink-0 items-center rounded border border-amber-300 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold leading-tight text-amber-900"
      >
        Experimental
      </span>
    </ToolTip>
  );
};

export const PrivateModelBadge = ({
  visibility,
  className,
}: {
  visibility: string | undefined;
  className?: string;
}) => {
  if (visibility !== "private") return null;

  return (
    <span
      title="Only you can see this model."
      className={cn(
        "inline-flex shrink-0 items-center rounded border border-grey px-2 py-0.5 font-semibold leading-tight text-grey",
        className,
      )}
    >
      Private
    </span>
  );
};

export const ArchivedModelBadge = ({
  status,
  className,
}: {
  status: string | undefined;
  className?: string;
}) => {
  if (status !== "archived") return null;

  return (
    <span
      title="This model is archived. Only its owner and admins can see it."
      className={cn(
        "inline-flex shrink-0 items-center rounded border border-transparent bg-light-gray px-2 py-0.5 font-semibold leading-tight text-dark",
        className,
      )}
    >
      Archived
    </span>
  );
};

export const SelectedModelBadge = ({ selected }: { selected: boolean }) => {
  if (!selected) return null;

  return (
    <span className="inline-flex shrink-0 items-center rounded border border-primary bg-primary/10 px-2 py-0.5 text-[10px] font-semibold leading-tight text-primary">
      Selected
    </span>
  );
};

/** Radio indicator dot. */
export const RadioDot = ({
  selected,
  darkBorder = false,
}: {
  selected: boolean;
  darkBorder?: boolean;
}) => (
  <span
    className={cn(
      "mt-0.5 shrink-0 w-4 h-4 rounded-full border-2 flex items-center justify-center",
      selected
        ? "border-primary"
        : darkBorder
          ? "border-dark"
          : "border-gray-border",
    )}
  >
    {selected && <span className="w-2 h-2 rounded-full bg-primary" />}
  </span>
);

export const FeatureBadge = ({ label }: { label: string | undefined }) => {
  const Icon = getFeatureIcon(label ?? "");
  return (
    <span className="inline-flex gap-2 items-center px-2 py-0.5 rounded bg-grey text-white text-xs font-medium">
      <Icon className="size-3" />
      {featureDisplayName(label ?? "")}
    </span>
  );
};

/** Country flag chip. */
export const CountryBadge = ({
  country,
  code,
  showBg = true,
}: {
  country: string;
  code: string;
  showBg?: boolean;
}) => (
  <span
    className={
      showBg
        ? "inline-flex gap-1.5 truncate items-center px-2 py-0.5 rounded bg-grey text-white text-xs font-medium"
        : "inline-flex gap-1.5 truncate items-center px-2 py-0.5 rounded  text-grey text-xs font-medium"
    }
  >
    <span aria-hidden>{flagEmoji(code)}</span>
    {country}
  </span>
);

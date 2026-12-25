import { Badge } from "@/components/ui/badge";
import { ToolTip } from "@/components/ui/tooltip";
import { useTryFairParams } from "@/features/try-fair/hooks/use-try-fair-params";
import { PredictionRequestStatus } from "@/enums";
import { TBadgeVariants } from "@/types";

const STATUS_PRESENTATION: Record<
  string,
  { label: string; variant: TBadgeVariants }
> = {
  [PredictionRequestStatus.SUBMITTED]: {
    label: "Submitted",
    variant: "yellow",
  },
  [PredictionRequestStatus.RUNNING]: {
    label: "In Progress",
    variant: "yellow",
  },
  [PredictionRequestStatus.COMPLETED]: { label: "Completed", variant: "green" },
  [PredictionRequestStatus.FAILED]: { label: "Failed", variant: "red" },
  [PredictionRequestStatus.CANCELLED]: { label: "Cancelled", variant: "red" },
};

const toTitleCase = (value: string) =>
  value.charAt(0).toUpperCase() + value.slice(1);

export const MapRequestStatusBadge = ({
  status,
  size = "default",
  error,
}: {
  status: string;
  /** "small" is the compact pill used on the mobile cards. */
  size?: "default" | "small";
  error?: string | null;
}) => {
  const presentation = STATUS_PRESENTATION[status?.toLowerCase()] ?? {
    label: status ? toTitleCase(status) : "Unknown",
    variant: "default" as TBadgeVariants,
  };

  const { mappingMode } = useTryFairParams();
  const showsReason =
    mappingMode === "advanced" &&
    status?.toLowerCase() === PredictionRequestStatus.FAILED &&
    Boolean(error);
  const badge = (
    <Badge
      variant={presentation.variant}
      focusable={showsReason}
      rounded
      className={
        size === "small"
          ? "!h-fit !px-2.5 !py-1 [&_span]:!text-[11px] [&_span]:!leading-none"
          : "!h-fit font-medium !px-3"
      }
    >
      {presentation.label}
    </Badge>
  );
  return showsReason ? (
    <ToolTip content={error} pinOnClick>
      {badge}
    </ToolTip>
  ) : (
    badge
  );
};

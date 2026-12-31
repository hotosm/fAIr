import { PinIcon } from "@/components/ui/icons/pin-icon";
import { cn } from "@/utils";

export const chip =
  "inline-flex shrink-0 items-center rounded border px-2 py-0.5 text-[11px] font-semibold leading-tight";

export const PinnedMark = ({
  title,
  className,
}: {
  title?: string;
  className?: string;
}) => (
  <span
    role="img"
    aria-label="Pinned"
    title={title}
    className={cn("inline-flex shrink-0 text-primary", className)}
  >
    <PinIcon aria-hidden className="size-4" />
  </span>
);

export const PrivateBadge = () => (
  <span
    title="Only the owner and admins can see this."
    className={cn(chip, "border-primary bg-primary text-white")}
  >
    Private
  </span>
);

export const ArchivedBadge = () => (
  <span
    title="Archived. Only the owner and admins can see this."
    className={cn(chip, "border-transparent bg-light-gray text-dark")}
  >
    Archived
  </span>
);

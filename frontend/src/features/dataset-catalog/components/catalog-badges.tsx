import { useAuth } from "@/app/providers/auth-provider";
import { TaskLabel, type TaskName } from "@/components/shared/task-label";
import { LineIcon } from "@/components/ui/icons/line-icon";
import { PointsIcon } from "@/components/ui/icons/points-icons";
import { PolygonIcon } from "@/components/ui/icons/polygon-icon";
import { useHuggingFaceRepo } from "@/features/dataset-catalog/api/catalog";
import type { FeatureShape } from "@/features/dataset-catalog/types";
import { cn } from "@/utils";

const SHAPE_ICONS = {
  Points: PointsIcon,
  Lines: LineIcon,
  Polygons: PolygonIcon,
};

export const ShapeTag = ({
  shape,
  task,
}: {
  shape?: FeatureShape;
  task?: TaskName;
}) => {
  if (!shape && !task) return null;
  const Icon = shape && SHAPE_ICONS[shape];
  return (
    <span className="inline-flex items-center gap-3 whitespace-nowrap text-xs font-medium leading-none text-dark">
      {Icon && (
        <span className="inline-flex items-center gap-1.5">
          <Icon aria-hidden className="size-3 shrink-0" />
          {shape}
        </span>
      )}
      {task && <TaskLabel task={task} />}
    </span>
  );
};

const chip =
  "inline-flex shrink-0 items-center rounded border px-2 py-0.5 text-[11px] font-semibold leading-tight";

export const PinnedBadge = () => (
  <span className={cn(chip, "border-primary bg-secondary text-primary")}>
    Pinned
  </span>
);

export const PrivateBadge = () => (
  <span
    title="Visible to the owner and admins"
    className={cn(chip, "border-primary bg-primary text-white")}
  >
    Private
  </span>
);

export const HuggingFaceBadge = ({ url }: { url: string | undefined }) => {
  const { isAuthenticated, user } = useAuth();
  const repo = useHuggingFaceRepo(url);
  if (!repo) return null;
  if (!repo.isPublic && !(isAuthenticated && user.is_staff)) return null;
  return (
    <span className={cn(chip, "border-grey text-dark")}>
      Hugging Face{repo.isPublic ? "" : " (private)"}
    </span>
  );
};

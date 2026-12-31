import { useAuth } from "@/app/providers/auth-provider";
import { chip } from "@/components/shared/state-badges";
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

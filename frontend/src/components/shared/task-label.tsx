import type { FC } from "react";
import { DetectionIcon } from "@/components/ui/icons/detection-icon";
import { SegmentationIcon } from "@/components/ui/icons/segmentation-icon";
import { TagsIcon } from "@/components/ui/icons/tag-icon";
import type { IconProps } from "@/types";

export type TaskName = "Segmentation" | "Detection" | "Classification";

const TASKS: Record<string, TaskName> = {
  "semantic-segmentation": "Segmentation",
  "instance-segmentation": "Segmentation",
  "object-detection": "Detection",
  classification: "Classification",
};

const TASK_ICONS: Record<TaskName, FC<IconProps>> = {
  Segmentation: SegmentationIcon,
  Detection: DetectionIcon,
  Classification: TagsIcon,
};

export const taskName = (tasks: string[] = []): TaskName | undefined =>
  tasks.map((task) => TASKS[task]).find(Boolean);

export const TaskLabel = ({
  task,
  children = task,
}: {
  task: TaskName | undefined;
  children?: string;
}) => {
  const Icon = task && TASK_ICONS[task];
  return (
    <span className="inline-flex items-center gap-1.5">
      {Icon && <Icon aria-hidden className="size-3 shrink-0" />}
      {children}
    </span>
  );
};

import { useStacModelItem } from "@/features/try-fair/hooks/use-base-models";
import type {
  CatalogEntry,
  FeatureShape,
} from "@/features/dataset-catalog/types";
import { type TaskName, taskName } from "@/components/shared/task-label";
import { shapeName } from "@/features/dataset-catalog/utils/entries";
import { formatResolution } from "@/features/dataset-catalog/utils/files-and-facts";

export const useEntryDetails = (
  entry: CatalogEntry,
): {
  shape?: FeatureShape;
  task?: TaskName;
  advancedLine: string;
} => {
  const { data: model } = useStacModelItem(entry.modelStacId);
  const facts = [
    entry.count !== null &&
      entry.tileCount !== undefined &&
      `${entry.tileCount.toLocaleString()} ${entry.tileCount === 1 ? "tile" : "tiles"}`,
    entry.tileShape && `${entry.tileShape[1]} px`,
    entry.gsd !== undefined && formatResolution(entry.gsd),
    entry.zoom !== undefined && `Zoom ${entry.zoom}`,
    entry.modelTitle,
  ];
  return {
    shape: entry.shape ?? shapeName(model?.properties.keywords),
    task: entry.task ?? taskName(model?.properties["mlm:tasks"]),
    advancedLine: facts.filter(Boolean).join(" · "),
  };
};

import { Link } from "react-router-dom";
import { StarIcon } from "@/components/ui/icons";
import {
  HuggingFaceBadge,
  PinnedBadge,
  PrivateBadge,
  ShapeTag,
} from "@/features/dataset-catalog/components/catalog-badges";
import { EntryPreview } from "@/features/dataset-catalog/components/entry-preview";
import { useEntryDetails } from "@/features/dataset-catalog/hooks/use-entry-details";
import type { CatalogEntry } from "@/features/dataset-catalog/types";
import { entryPath } from "@/features/dataset-catalog/utils/entries";
import { FeatureBadge } from "@/features/try-fair/components/model-picker/model-picker-badges";
import { cn } from "@/utils";

export const CatalogCard = ({
  entry,
  advanced,
  selected = false,
  onSelect,
}: {
  entry: CatalogEntry;
  advanced: boolean;
  selected?: boolean;
  onSelect?: (id: number) => void;
}) => {
  const { shape, task, advancedLine } = useEntryDetails(entry);
  return (
    <Link
      to={entryPath(entry)}
      id={`catalog-card-${entry.id}`}
      onMouseEnter={() => onSelect?.(entry.id)}
      onFocus={() => onSelect?.(entry.id)}
      className={cn(
        "flex shrink-0 flex-col overflow-hidden rounded-xl bg-frosted-blue text-dark transition-shadow hover:shadow-md",
        selected && "ring-1 ring-primary",
      )}
    >
      <EntryPreview entry={entry} className="aspect-[7/4] w-full" />
      <div className="flex flex-1 flex-col gap-2.5 px-4 pb-4 pt-3.5">
        <h2
          title={entry.title}
          className="line-clamp-2 break-words text-base font-medium leading-[22px] md:min-h-11"
        >
          {entry.title}
        </h2>
        <div className="flex min-h-5 items-start gap-2">
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1.5">
            {entry.category && <FeatureBadge label={entry.category} />}
            {entry.isPinned && <PinnedBadge />}
            {entry.isPrivate && <PrivateBadge />}
            <HuggingFaceBadge url={entry.huggingFaceUrl} />
          </div>
          <span className="ml-auto text-sm leading-5 text-grey">
            #{entry.id}
          </span>
        </div>
        <div className="flex min-h-3">
          <ShapeTag shape={shape} task={task} />
        </div>
        <p title={entry.madeBy} className="line-clamp-2 text-sm text-grey">
          By: <span className="text-dark">{entry.madeBy}</span>
        </p>
        {advanced && (
          <div className="mt-auto flex items-center gap-2 text-xs text-grey">
            <p title={advancedLine} className="min-w-0 truncate">
              {advancedLine}
            </p>
            {!entry.isPrivate && (
              <span className="ml-auto flex shrink-0 items-center gap-1">
                <StarIcon aria-hidden className="size-3.5" />
                <span className="sr-only">Stars:</span>
                {entry.starCount}
              </span>
            )}
          </div>
        )}
      </div>
    </Link>
  );
};

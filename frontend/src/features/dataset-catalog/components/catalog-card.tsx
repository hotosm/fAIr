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
import { countNoun, entryPath } from "@/features/dataset-catalog/utils/entries";
import { FeatureBadge } from "@/features/try-fair/components/model-picker/model-picker-badges";
import { cn } from "@/utils";

/** Datasets built before label counts were recorded show their tiles instead. */
const CountAndOwner = ({ entry }: { entry: CatalogEntry }) => {
  const count = entry.count ?? entry.tileCount;
  return (
    <div className="mt-auto flex items-center gap-3 text-sm text-grey">
      <span className="shrink-0 rounded bg-primary px-1.5 text-xs font-medium leading-5 text-white">
        ID: {entry.id}
      </span>
      {count !== undefined && (
        <p className="shrink-0">
          <b className="font-semibold text-dark">{count.toLocaleString()}</b>{" "}
          {entry.count === null
            ? `tile${count === 1 ? "" : "s"}`
            : countNoun(entry.kind, count)}
        </p>
      )}
      <p title={entry.username} className="ml-auto min-w-0 truncate">
        By: <span className="text-dark">{entry.username}</span>
      </p>
    </div>
  );
};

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
        <h2 className="break-words text-base font-medium leading-[22px]">
          {entry.title}
        </h2>
        <div className="flex min-h-5 flex-wrap items-center gap-x-2 gap-y-1.5">
          {entry.category && <FeatureBadge label={entry.category} />}
          <ShapeTag shape={shape} task={task} />
          {entry.isPinned && <PinnedBadge />}
          {entry.isPrivate && <PrivateBadge />}
          <HuggingFaceBadge url={entry.huggingFaceUrl} />
        </div>
        <CountAndOwner entry={entry} />
        {advanced && (
          <div className="flex items-center gap-2 text-xs text-grey">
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

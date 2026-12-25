import { useEffect, useRef, useState } from "react";
import type { CatalogEntry } from "@/features/dataset-catalog/types";
import { getPreview } from "@/features/dataset-catalog/utils/preview-renderer";
import { cn } from "@/utils";

type EntryPreviewProps = { entry: CatalogEntry; className?: string };

export const EntryPreview = ({ entry, className }: EntryPreviewProps) => {
  const boxRef = useRef<HTMLDivElement>(null);
  const [picture, setPicture] = useState<string>();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    const observer = new IntersectionObserver(
      ([box]) => {
        if (!box.isIntersecting) return;
        observer.disconnect();
        getPreview(entry).then(
          (url) => active && setPicture(url),
          () => active && setFailed(true),
        );
      },
      { rootMargin: "200px" },
    );
    observer.observe(boxRef.current!);
    return () => {
      active = false;
      observer.disconnect();
    };
  }, [entry.kind, entry.id, entry.overlay?.layer]);

  return (
    <div
      ref={boxRef}
      className={cn(
        "flex shrink-0 items-center justify-center overflow-hidden bg-off-white",
        !picture && !failed && "animate-pulse bg-light-gray",
        className,
      )}
    >
      {picture ? (
        <img src={picture} alt="" className="size-full object-cover" />
      ) : (
        failed && (
          <span className="p-2 text-center text-xs text-grey">
            Preview not available
          </span>
        )
      )}
    </div>
  );
};

import { useEffect, useRef, useState } from "react";
import type { CatalogEntry } from "@/features/dataset-catalog/types";
import { getPreview } from "@/features/dataset-catalog/utils/preview-renderer";
import { cn } from "@/utils";

type EntryPreviewProps = { entry: CatalogEntry; className?: string };

export const EntryPreview = ({ entry, className }: EntryPreviewProps) => {
  const boxRef = useRef<HTMLDivElement>(null);
  const [drawn, setDrawn] = useState<string>();
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (entry.thumbnailUrl) return;
    let active = true;
    const observer = new IntersectionObserver(
      ([box]) => {
        if (!box.isIntersecting) return;
        observer.disconnect();
        getPreview(entry).then(
          (url) => active && setDrawn(url),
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
  }, [entry.kind, entry.id, entry.overlay?.layer, entry.thumbnailUrl]);

  const picture = entry.thumbnailUrl ?? drawn;
  return (
    <div
      ref={boxRef}
      className={cn(
        "flex shrink-0 items-center justify-center overflow-hidden bg-off-white",
        !loaded && !failed && "animate-pulse bg-light-gray",
        className,
      )}
    >
      {failed ? (
        <span className="p-2 text-center text-xs text-grey">
          Preview not available
        </span>
      ) : (
        picture && (
          <img
            src={picture}
            alt=""
            loading="lazy"
            onLoad={() => setLoaded(true)}
            onError={() => setFailed(true)}
            className={cn("size-full object-cover", !loaded && "opacity-0")}
          />
        )
      )}
    </div>
  );
};

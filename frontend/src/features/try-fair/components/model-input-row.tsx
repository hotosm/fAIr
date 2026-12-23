import { ChevronDownIcon } from "@/components/ui/icons";
import { PictureIcon } from "@/components/ui/icons/picture-icon";
import { lngLatToTileCoords } from "@/features/try-fair/utils/tile-math";
import type { BBOX } from "@/types";
import { transformImageryRequest } from "@/features/try-fair/api/hot-imagery";

export type ModelInputSummary = {
  title: string;
  subtext: string;
  thumbnails: string[];
};

/** The tile of an XYZ template at the centre of `bbox`; null for other URLs. */
export const tileThumbnailUrl = (
  template: string,
  bbox: BBOX | null,
  zoom: number,
): string | null => {
  if (!bbox || !/\{z\}.*\{x\}.*\{y\}/.test(template)) return null;
  const { tileX, tileY } = lngLatToTileCoords(
    (bbox[1] + bbox[3]) / 2,
    (bbox[0] + bbox[2]) / 2,
    zoom,
  );
  return transformImageryRequest(
    template
      .replace("{z}", String(zoom))
      .replace("{x}", String(Math.floor(tileX)))
      .replace("{y}", String(Math.floor(tileY))),
  ).url;
};

const Thumbnails = ({ urls }: { urls: string[] }) => {
  if (urls.length === 0)
    return (
      <span className="flex size-10 shrink-0 items-center justify-center rounded bg-off-white text-grey">
        <PictureIcon className="size-5" />
      </span>
    );
  if (urls.length === 1)
    return (
      <img
        src={urls[0]}
        alt=""
        className="size-10 shrink-0 rounded object-cover"
      />
    );
  const shown = urls.slice(0, 3).reverse();
  return (
    <span
      className="relative h-10 shrink-0"
      style={{ width: 32 + (shown.length - 1) * 6 }}
    >
      {shown.map((url, index) => (
        <img
          key={`${index}-${url}`}
          src={url}
          alt=""
          className="absolute size-8 rounded-md border-2 border-white object-cover"
          style={{ left: index * 6, top: index * 3 }}
        />
      ))}
    </span>
  );
};

export const ModelInputRow = ({
  summary,
  onChange,
  disabled = false,
  label,
}: {
  summary: ModelInputSummary;
  onChange?: () => void;
  disabled?: boolean;
  /** What the row holds, e.g. "Imagery"; names the button for screen readers. */
  label?: string;
}) => (
  <button
    type="button"
    onClick={onChange}
    aria-label={
      label &&
      `Change ${label.toLowerCase()}: ${[summary.title, summary.subtext].filter(Boolean).join(", ")}`
    }
    disabled={disabled}
    className="w-full flex items-center justify-between gap-3 bg-gray-white border border-gray-border rounded-lg px-3 py-2.5 transition-colors hover:border-grey disabled:cursor-wait"
  >
    <Thumbnails urls={summary.thumbnails} />
    <span className="flex min-w-0 flex-1 flex-col text-left">
      <span
        className="truncate text-sm font-medium text-dark"
        title={summary.title}
      >
        {summary.title}
      </span>
      {summary.subtext && (
        <span className="truncate text-xs text-grey" title={summary.subtext}>
          {summary.subtext}
        </span>
      )}
    </span>
    <ChevronDownIcon className="size-4 text-grey shrink-0" />
  </button>
);

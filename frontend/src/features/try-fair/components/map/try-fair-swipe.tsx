import { Map } from "maplibre-gl";
import {
  ComponentProps,
  KeyboardEvent,
  PointerEvent,
  ReactNode,
  useEffect,
  useRef,
  useState,
} from "react";
import { TMS_LAYER_ID } from "@/config";
import { TileServiceType } from "@/enums";
import { TryFairMapOutputType } from "@/enums/try-fair";
import {
  extractTileJSONURL,
  getTileServerTypeFromURL,
  OPENAERIALMAP_TILESERVER_URL_REGEX_PATTERN,
} from "@/utils";
import { BBOX } from "@/types";
import { transformImageryRequest } from "@/features/try-fair/api/hot-imagery";
import { TryFairPredictionsLayer } from "@/features/try-fair/components/map/try-fair-prediction-results";
import { PredictionClassStyle } from "@/features/try-fair/utils/prediction-classes";
import {
  FeatureFeedbackOverlay,
  type FeatureFeedbackState,
} from "@/features/feedback";

const MIN_DIVIDER_PERCENT = 5;
const MAX_DIVIDER_PERCENT = 95;
const KEYBOARD_STEP_PERCENT = 5;
// Swipe labels clear the phone's Mode/Menu chips and the desktop panel over the map (16 px in, 300 px wide).
export const SWIPE_LABEL_INSET = {
  phone: { top: 60, left: 12 },
  desktop: { top: 20, left: 332 },
};
const SIDE_LABEL =
  "absolute max-w-56 truncate rounded bg-black/60 px-2 py-1 text-xs font-semibold text-white";

type TryFairSwipeProps = {
  map: Map | null;
  preImageryUrl?: string | null;
  predictions: GeoJSON.FeatureCollection | null;
  predictionBBox: BBOX | null;
  predictionGridZoom?: number;
  outputType: TryFairMapOutputType;
  classStyle?: PredictionClassStyle | null;
  labels?: [string, string];
  /** Top offset of both labels and left offset of the left label, in px, to clear controls over the map. */
  labelInset?: { top: number; left: number };
  /** Marks on `predictions`, drawn on this side too. */
  feedback?: FeatureFeedbackState | null;
  canMark?: boolean;
  tiles?: ComponentProps<typeof TryFairPredictionsLayer>["tiles"];
  /** Draws under the predictions on this side's own map. */
  underlay?: (preMap: Map | null) => ReactNode;
};

// OpenAerialMap tile URLs redirect without CORS headers, so they load through their TileJSON as on the main map.
const rasterSource = (imageryUrl: string) => {
  if (OPENAERIALMAP_TILESERVER_URL_REGEX_PATTERN.test(imageryUrl)) {
    return { url: extractTileJSONURL(imageryUrl) };
  }
  if (
    imageryUrl.startsWith("pmtiles://") ||
    getTileServerTypeFromURL(imageryUrl) === TileServiceType.TILEJSON
  ) {
    return { url: imageryUrl };
  }
  return { tiles: [imageryUrl] };
};

const clampDivider = (percent: number, minimum: number) =>
  Math.min(MAX_DIVIDER_PERCENT, Math.max(minimum, percent));

/**
 * Pre/post swipe for models that declare `fair:preview.pre_imagery`, or
 * another result being compared: a non-interactive map of that imagery, synced
 * to the main map and clipped left of a draggable divider.
 */
export const TryFairSwipe = ({
  map,
  preImageryUrl,
  predictions,
  predictionBBox,
  predictionGridZoom,
  outputType,
  classStyle,
  labels: [leftLabel, rightLabel] = ["Pre", "Post"],
  labelInset = SWIPE_LABEL_INSET.phone,
  feedback,
  canMark = false,
  tiles,
  underlay,
}: TryFairSwipeProps) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [preMap, setPreMap] = useState<Map | null>(null);
  const [dividerPercent, setDividerPercent] = useState(50);

  useEffect(() => {
    if (!map || !preImageryUrl || !containerRef.current) return;
    const createdMap = new Map({
      container: containerRef.current,
      style: {
        version: 8,
        sources: {
          pre: {
            type: "raster",
            ...rasterSource(preImageryUrl),
            tileSize: 256,
          },
        },
        layers: [{ id: "pre", type: "raster", source: "pre" }],
      },
      transformRequest: transformImageryRequest,
      center: map.getCenter(),
      zoom: map.getZoom(),
      bearing: map.getBearing(),
      pitch: map.getPitch(),
      interactive: false,
      attributionControl: false,
    });
    // Exposed only once loaded so the predictions layer can add sources safely.
    createdMap.once("load", () => setPreMap(createdMap));
    const sync = () => {
      createdMap.jumpTo({
        center: map.getCenter(),
        zoom: map.getZoom(),
        bearing: map.getBearing(),
        pitch: map.getPitch(),
      });
    };
    map.on("move", sync);
    return () => {
      map.off("move", sync);
      setPreMap(null);
      createdMap.remove();
    };
  }, [map, preImageryUrl]);

  // The Layers control only reaches the main map, so the before side copies its visibility: imagery onto "pre", predictions by layer id.
  useEffect(() => {
    if (!map || !preMap) return;
    const mirror = () => {
      for (const { id } of preMap.getStyle().layers) {
        const sourceId = id === "pre" ? TMS_LAYER_ID : id;
        if (!map.getLayer(sourceId)) continue;
        preMap.setLayoutProperty(
          id,
          "visibility",
          map.getLayoutProperty(sourceId, "visibility") ?? "visible",
        );
      }
    };
    mirror();
    map.on("styledata", mirror);
    preMap.on("styledata", mirror);
    return () => {
      map.off("styledata", mirror);
      preMap.off("styledata", mirror);
    };
  }, [map, preMap]);

  // The handle stops where the left label starts, so the side panel never covers it.
  const [minimumPercent, setMinimumPercent] = useState(MIN_DIVIDER_PERCENT);
  useEffect(() => {
    const container = containerRef.current;
    if (!map || !preImageryUrl || !container) return;
    const observer = new ResizeObserver(() => {
      const { width } = container.getBoundingClientRect();
      setMinimumPercent(
        width
          ? Math.max(MIN_DIVIDER_PERCENT, (labelInset.left / width) * 100)
          : MIN_DIVIDER_PERCENT,
      );
    });
    observer.observe(container);
    return () => observer.disconnect();
  }, [map, preImageryUrl, labelInset.left]);
  const shownPercent = Math.max(dividerPercent, minimumPercent);

  const moveDividerTo = (clientX: number) => {
    if (!containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    setDividerPercent(
      clampDivider(((clientX - rect.left) / rect.width) * 100, minimumPercent),
    );
  };

  const handlePointerDown = (event: PointerEvent<HTMLButtonElement>) => {
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const handlePointerMove = (event: PointerEvent<HTMLButtonElement>) => {
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      moveDividerTo(event.clientX);
    }
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    const step =
      event.key === "ArrowLeft"
        ? -KEYBOARD_STEP_PERCENT
        : event.key === "ArrowRight"
          ? KEYBOARD_STEP_PERCENT
          : 0;
    if (!step) return;
    event.preventDefault();
    setDividerPercent((current) =>
      clampDivider(Math.max(current, minimumPercent) + step, minimumPercent),
    );
  };

  if (!map || !preImageryUrl) return null;

  return (
    <>
      <div
        ref={containerRef}
        className="absolute inset-0 pointer-events-none"
        style={{ clipPath: `inset(0 ${100 - shownPercent}% 0 0)` }}
      />
      {underlay?.(preMap)}
      <TryFairPredictionsLayer
        map={preMap}
        predictions={predictions}
        predictionBBox={predictionBBox}
        predictionGridZoom={predictionGridZoom}
        outputType={outputType}
        classStyle={classStyle}
        tiles={tiles}
      />
      {feedback && (
        <FeatureFeedbackOverlay
          map={preMap}
          predictions={predictions}
          feedback={feedback}
          enabled={canMark}
          classStyle={classStyle}
        />
      )}
      <div
        className="absolute inset-0 z-[4] pointer-events-none"
        style={{ clipPath: `inset(0 ${100 - shownPercent}% 0 0)` }}
      >
        <span className={SIDE_LABEL} style={labelInset}>
          {leftLabel}
        </span>
      </div>
      <div
        className="absolute inset-0 z-[4] pointer-events-none"
        style={{ clipPath: `inset(0 0 0 ${shownPercent}%)` }}
      >
        <span
          className={`${SIDE_LABEL} right-14`}
          style={{ top: labelInset.top }}
        >
          {rightLabel}
        </span>
      </div>
      <div
        className="absolute top-0 bottom-0 z-[4] pointer-events-none"
        style={{ left: `${shownPercent}%`, transform: "translateX(-50%)" }}
      >
        <div className="mx-auto h-full w-0.5 bg-white/90 shadow" />
      </div>
      {/* The line stays under the legend; only the handle draws over it, higher on phones so the open legend leaves it clear. */}
      <button
        type="button"
        role="slider"
        aria-label={`Drag to compare ${leftLabel} and ${rightLabel}`}
        aria-valuemin={Math.round(minimumPercent)}
        aria-valuemax={MAX_DIVIDER_PERCENT}
        aria-valuenow={Math.round(shownPercent)}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onKeyDown={handleKeyDown}
        style={{ left: `${shownPercent}%`, touchAction: "none" }}
        className="absolute top-1/3 md:top-1/2 z-[11] flex size-8 -translate-x-1/2 -translate-y-1/2 cursor-ew-resize items-center justify-center rounded-full border border-gray-border bg-white text-dark shadow-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
      >
        <span className="text-xs">&#8660;</span>
      </button>
    </>
  );
};

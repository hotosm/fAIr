import { Map } from "maplibre-gl";
import {
  KeyboardEvent,
  PointerEvent,
  useEffect,
  useRef,
  useState,
} from "react";
import { TileServiceType } from "@/enums";
import { TryFairMapOutputType } from "@/enums/try-fair";
import {
  extractTileJSONURL,
  getTileServerTypeFromURL,
  OPENAERIALMAP_TILESERVER_URL_REGEX_PATTERN,
} from "@/utils";
import { BBOX } from "@/types";
import { TryFairPredictionsLayer } from "@/features/try-fair/components/map/try-fair-prediction-results";
import { PredictionClassStyle } from "@/features/try-fair/utils/prediction-classes";

const MIN_DIVIDER_PERCENT = 5;
const MAX_DIVIDER_PERCENT = 95;
const KEYBOARD_STEP_PERCENT = 5;
const SIDE_LABEL =
  "absolute top-1/2 -translate-y-1/2 rounded bg-black/60 px-1.5 py-0.5 text-[11px] leading-none font-semibold uppercase tracking-wide text-white pointer-events-none truncate";
const LABEL_MAX_WIDTH_PX = 224;
const LABEL_MIN_WIDTH_PX = 64;
const LABEL_GAP_PX = 28;

type TryFairSwipeProps = {
  map: Map | null;
  preImageryUrl?: string | null;
  predictions: GeoJSON.FeatureCollection | null;
  predictionBBox: BBOX | null;
  predictionGridZoom?: number;
  outputType: TryFairMapOutputType;
  classStyle?: PredictionClassStyle | null;
  labels?: [string, string];
};

// OpenAerialMap tile URLs redirect without CORS headers, so they load through their TileJSON as on the main map.
const rasterSource = (imageryUrl: string) => {
  if (OPENAERIALMAP_TILESERVER_URL_REGEX_PATTERN.test(imageryUrl)) {
    return { url: extractTileJSONURL(imageryUrl) };
  }
  if (getTileServerTypeFromURL(imageryUrl) === TileServiceType.TILEJSON) {
    return { url: imageryUrl };
  }
  return { tiles: [imageryUrl] };
};

const clampDivider = (percent: number) =>
  Math.min(MAX_DIVIDER_PERCENT, Math.max(MIN_DIVIDER_PERCENT, percent));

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

  const moveDividerTo = (clientX: number) => {
    if (!containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    setDividerPercent(clampDivider(((clientX - rect.left) / rect.width) * 100));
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
    setDividerPercent((current) => clampDivider(current + step));
  };

  if (!map || !preImageryUrl) return null;

  const mapWidth = map.getContainer().clientWidth;
  const labelStyle = (sidePercent: number) => {
    const room = (mapWidth * sidePercent) / 100 - LABEL_GAP_PX;
    return {
      maxWidth: Math.min(LABEL_MAX_WIDTH_PX, room),
      opacity: room >= LABEL_MIN_WIDTH_PX ? 1 : 0,
    };
  };

  return (
    <>
      <div
        ref={containerRef}
        className="absolute inset-0 pointer-events-none"
        style={{ clipPath: `inset(0 ${100 - dividerPercent}% 0 0)` }}
      />
      <TryFairPredictionsLayer
        map={preMap}
        predictions={predictions}
        predictionBBox={predictionBBox}
        predictionGridZoom={predictionGridZoom}
        outputType={outputType}
        classStyle={classStyle}
      />
      <div
        className="absolute top-0 bottom-0 z-[4]"
        style={{ left: `${dividerPercent}%`, transform: "translateX(-50%)" }}
      >
        <div className="mx-auto h-full w-0.5 bg-white/90 shadow" />
        <span
          className={`${SIDE_LABEL} right-full mr-5`}
          style={labelStyle(dividerPercent)}
        >
          {leftLabel}
        </span>
        <span
          className={`${SIDE_LABEL} left-full ml-5`}
          style={labelStyle(100 - dividerPercent)}
        >
          {rightLabel}
        </span>
        <button
          type="button"
          role="slider"
          aria-label={`Drag to compare ${leftLabel} and ${rightLabel}`}
          aria-valuemin={MIN_DIVIDER_PERCENT}
          aria-valuemax={MAX_DIVIDER_PERCENT}
          aria-valuenow={Math.round(dividerPercent)}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onKeyDown={handleKeyDown}
          style={{ touchAction: "none" }}
          className="absolute top-1/2 left-1/2 flex size-8 -translate-x-1/2 -translate-y-1/2 cursor-ew-resize items-center justify-center rounded-full border border-gray-border bg-white text-dark shadow-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          <span className="text-xs">&#8660;</span>
        </button>
      </div>
    </>
  );
};

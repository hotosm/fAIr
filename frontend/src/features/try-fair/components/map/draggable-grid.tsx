import { useAuth } from "@/app/providers/auth-provider";
import { RefObject, useEffect, useMemo, useState } from "react";
import { Map } from "maplibre-gl";
import { BBOX } from "@/types";
import { TryFairResolution } from "@/enums/try-fair";
import { TryFairMapOutputType } from "@/enums/try-fair";
import { useTileGrid } from "@/features/try-fair/hooks/use-tile-grid";
import { useGridDrag } from "@/features/try-fair/hooks/use-grid-drag";
import { useGridVisibility } from "@/features/try-fair/hooks/use-grid-visibility";
import { useTryFairParams } from "@/features/try-fair/hooks/use-try-fair-params";
import { useShowHoverDetails } from "@/features/try-fair/hooks/use-show-hover-details";
import {
  describePredictedFeature,
  PredictionClassStyle,
} from "@/features/try-fair/utils/prediction-classes";
import { GridOffScreenNudge } from "@/features/try-fair/components/map/grid-off-screen-nudge";
import { computeCenteredAnchor } from "@/features/try-fair/utils/tile-math";
import {
  type GridScreenGeometry,
  useGridScreenGeometry,
  screenLineToPointsAttr,
} from "@/features/try-fair/hooks/use-grid-screen-geometry";

/** Grid line colour  */
const GRID_LINE_COLOR = "#EF4444";

const CHOROPLETH_FILL_LAYER_ID = "try-fair-predictions-choropleth-fill";
const PREDICTION_FILL_LAYER_ID = "try-fair-predictions-fill";
const PREDICTION_CIRCLE_LAYER_ID = "try-fair-predictions-circle";

/** The grid lines of the try-now area, drawn inside an `<svg>`. */
export const TryFairGridLines = ({
  verticalLines,
  horizontalLines,
}: Pick<GridScreenGeometry, "verticalLines" | "horizontalLines">) => (
  <>
    {verticalLines.map((line, index) => {
      const isBorderLine = index === 0 || index === verticalLines.length - 1;
      return (
        <polyline
          key={`grid-v-${index}`}
          points={screenLineToPointsAttr(line)}
          fill="none"
          stroke={GRID_LINE_COLOR}
          strokeOpacity={isBorderLine ? 1 : 0.75}
          strokeWidth={isBorderLine ? 3 : 1}
        />
      );
    })}
    {horizontalLines.map((line, index) => {
      const isBorderLine = index === 0 || index === horizontalLines.length - 1;
      return (
        <polyline
          key={`grid-h-${index}`}
          points={screenLineToPointsAttr(line)}
          fill="none"
          stroke={GRID_LINE_COLOR}
          strokeOpacity={isBorderLine ? 1 : 0.75}
          strokeWidth={isBorderLine ? 3 : 1}
        />
      );
    })}
  </>
);

type TryFairDraggableGridProps = {
  map: Map | null;
  mapContainerRef: RefObject<HTMLDivElement | null>;
  onBBoxChange: (bbox: BBOX, tileZoom: number) => void;
  /** Imagery center from tileJSON — snaps the grid here when it resolves. */
  center?: [number, number];
  /** Current resolution selection — triggers a re-center when it changes. */
  resolution?: TryFairResolution | number;
  /** When true, grid dragging is disabled. */
  isPredicting?: boolean;
  hasNoResults?: boolean;
  /** Currently selected output type — used to name the export file. */
  outputType?: TryFairMapOutputType;
  /** Bounding box used for the current prediction result. */
  predictionBBox?: BBOX | null;
  /** Grid zoom used for the current prediction result. */
  predictionGridZoom?: number | null;
  classStyle?: PredictionClassStyle | null;
  isFeedbackOpen?: boolean;
};

type HoverTooltip = {
  x: number;
  y: number;
  rows: { label: string; value: string }[];
} | null;

export const TryFairDraggableGrid = ({
  map,
  mapContainerRef,
  onBBoxChange,
  center: imageryCenter,
  resolution,
  isPredicting = false,
  hasNoResults = false,
  outputType,
  classStyle,
  isFeedbackOpen = false,
}: TryFairDraggableGridProps) => {
  // Grid anchor & bbox management

  const { mappingMode } = useTryFairParams();
  const { isAuthenticated } = useAuth();
  const showHoverDetails = useShowHoverDetails();
  const showFeatureDetails =
    isAuthenticated &&
    mappingMode === "advanced" &&
    !isFeedbackOpen &&
    showHoverDetails;
  const [isNoResultsDismissed, setIsNoResultsDismissed] = useState(false);

  const { anchor, setAnchor } = useTileGrid({
    map,
    imageryCenter,
    resolution,
    onBBoxChange,
  });

  useEffect(() => {
    if (hasNoResults) setIsNoResultsDismissed(false);
  }, [hasNoResults]);

  useEffect(() => {
    if (!map || !hasNoResults) return;

    const dismiss = () => setIsNoResultsDismissed(true);
    map.on("click", dismiss);
    map.on("mousedown", dismiss);
    map.on("touchstart", dismiss);
    map.on("zoomstart", dismiss);

    return () => {
      map.off("click", dismiss);
      map.off("mousedown", dismiss);
      map.off("touchstart", dismiss);
      map.off("zoomstart", dismiss);
    };
  }, [hasNoResults, map]);

  //  Drag interaction

  const [hoverTooltip, setHoverTooltip] = useState<HoverTooltip>(null);

  useEffect(() => {
    setHoverTooltip(null);
  }, [showFeatureDetails, outputType]);

  //  Screen projection

  const screenGeometry = useGridScreenGeometry({
    map,
    mapContainerRef,
    anchor,
  });

  // Disable dragging when the grid covers ≥95% of the viewport height —
  // at that size it blocks the entire map and dragging becomes impractical.
  const gridCoversScreen = useMemo(() => {
    if (!screenGeometry || !mapContainerRef.current) return false;
    const { horizontalLines } = screenGeometry;
    const topY = horizontalLines[0].y1;
    const bottomY = horizontalLines[horizontalLines.length - 1].y1;
    const gridHeight = Math.abs(bottomY - topY);
    const containerHeight = mapContainerRef.current.clientHeight;
    return gridHeight / containerHeight >= 0.95;
  }, [screenGeometry, mapContainerRef]);

  const dragDisabled = isPredicting || gridCoversScreen;

  // Shift+drag belongs to MapLibre's box select, so the grid lets the pointer through.
  const [isShiftHeld, setIsShiftHeld] = useState(false);
  useEffect(() => {
    const update = (event: KeyboardEvent) => setIsShiftHeld(event.shiftKey);
    const release = () => setIsShiftHeld(false);
    window.addEventListener("keydown", update);
    window.addEventListener("keyup", update);
    window.addEventListener("blur", release);
    return () => {
      window.removeEventListener("keydown", update);
      window.removeEventListener("keyup", update);
      window.removeEventListener("blur", release);
    };
  }, []);

  const { handlePointerDown } = useGridDrag({
    map,
    mapContainerRef,
    anchor,
    setAnchor,
    disabled: dragDisabled,
  });

  //  Off-screen nudge

  // The grid is the prediction AOI, so it intentionally stays put when the
  // user pans. Detect when it's been left off-screen and offer a one-tap way
  // to bring it to the current view.
  const gridVisibility = useGridVisibility({
    map,
    mapContainerRef,
    anchor,
    disabled: isPredicting,
  });

  const handleBringGridToView = () => {
    if (!map || !anchor) return;
    const center = map.getCenter();
    setAnchor(
      computeCenteredAnchor({ lng: center.lng, lat: center.lat }, anchor.z),
    );
  };

  //  Render

  if (!screenGeometry) return null;

  const { verticalLines, horizontalLines } = screenGeometry;
  const gridCenter = {
    x: (verticalLines[0].x1 + verticalLines[verticalLines.length - 1].x1) / 2,
    y:
      (horizontalLines[0].y1 + horizontalLines[horizontalLines.length - 1].y1) /
      2,
  };

  // Four corners of the grid boundary for the transparent drag polygon.
  // The right edge is the last vertical line (count varies by tile zoom).
  const lastVerticalIndex = verticalLines.length - 1;
  const rightEdge = verticalLines[lastVerticalIndex];
  const dragSurfacePoints = [
    `${verticalLines[0].x1},${verticalLines[0].y1}`,
    `${rightEdge.x1},${rightEdge.y1}`,
    `${rightEdge.x2},${rightEdge.y2}`,
    `${verticalLines[0].x2},${verticalLines[0].y2}`,
  ].join(" ");

  // The move cursor tells dragging the grid apart from panning the map, which shows the hand.
  const cursorStyle = dragDisabled ? "cursor-not-allowed" : "cursor-move";

  const handleDragSurfacePointerMove = (
    e: React.PointerEvent<SVGPolygonElement>,
  ) => {
    const predictionLayers = (
      outputType === TryFairMapOutputType.CLUSTER
        ? [CHOROPLETH_FILL_LAYER_ID]
        : outputType === TryFairMapOutputType.POINTS
          ? [PREDICTION_CIRCLE_LAYER_ID]
          : outputType === TryFairMapOutputType.POLYGON
            ? [PREDICTION_FILL_LAYER_ID, PREDICTION_CIRCLE_LAYER_ID]
            : []
    ).filter((id) => map?.getLayer(id));
    if (!map || !predictionLayers.length) {
      setHoverTooltip(null);
      return;
    }

    const canvasRect = map.getCanvas().getBoundingClientRect();
    const point = {
      x: e.clientX - canvasRect.left,
      y: e.clientY - canvasRect.top,
    };
    const queryPoint: [number, number] = [point.x, point.y];

    const feature = map.queryRenderedFeatures(queryPoint, {
      layers: predictionLayers,
    });
    if (!feature.length) {
      setHoverTooltip(null);
      return;
    }

    if (outputType === TryFairMapOutputType.CLUSTER) {
      setHoverTooltip({
        x: point.x,
        y: point.y,
        rows: [
          {
            label: "Features detected",
            value: Number(feature[0].properties?.count ?? 0).toLocaleString(),
          },
        ],
      });
      return;
    }

    const rows =
      showFeatureDetails && classStyle
        ? describePredictedFeature(classStyle, feature[0].properties ?? {})
        : [];
    setHoverTooltip(rows.length ? { x: point.x, y: point.y, rows } : null);
  };

  const handleDragSurfaceWheel = (e: React.WheelEvent<SVGPolygonElement>) => {
    if (!map || isPredicting) return;
    setIsNoResultsDismissed(true);

    // The draggable overlay sits on top of the map and captures wheel/trackpad
    // gestures. Forward zoom intent to the map so users can zoom while hovering
    // inside the grid.
    e.preventDefault();
    e.stopPropagation();

    const canvasRect = map.getCanvas().getBoundingClientRect();
    const point = {
      x: e.clientX - canvasRect.left,
      y: e.clientY - canvasRect.top,
    };

    const zoomDelta = -e.deltaY / 300;
    const nextZoom = map.getZoom() + zoomDelta;

    map.zoomTo(nextZoom, {
      around: map.unproject([point.x, point.y]),
      duration: 0,
    });
  };

  return (
    <div className="absolute inset-0 pointer-events-none" style={{ zIndex: 1 }}>
      <svg className="absolute inset-0 w-full h-full overflow-visible">
        {/* Transparent drag surface covering the entire grid */}
        <polygon
          points={dragSurfacePoints}
          fill="transparent"
          className={`${dragDisabled || isShiftHeld ? "pointer-events-none" : "pointer-events-auto"} ${cursorStyle}`}
          style={{ touchAction: "none" }}
          onPointerDown={(event) => {
            setIsNoResultsDismissed(true);
            handlePointerDown(event);
          }}
          onPointerMove={handleDragSurfacePointerMove}
          onPointerLeave={() => setHoverTooltip(null)}
          onWheel={handleDragSurfaceWheel}
        />

        <TryFairGridLines
          verticalLines={verticalLines}
          horizontalLines={horizontalLines}
        />
      </svg>

      {/* Nudge to bring the grid back when it's been panned off-screen */}
      <GridOffScreenNudge
        visibility={gridVisibility}
        onBringGrid={handleBringGridToView}
      />

      {hasNoResults && !isNoResultsDismissed && (
        <div
          className="absolute z-30 -translate-x-1/2 -translate-y-1/2 rounded-full border border-gray-border bg-white px-3 py-1.5 text-xs font-medium text-dark shadow-md"
          style={{ left: gridCenter.x, top: gridCenter.y }}
        >
          No results returned
        </div>
      )}

      {hoverTooltip ? (
        <div
          className="pointer-events-none absolute z-50"
          style={{ left: hoverTooltip.x, top: hoverTooltip.y }}
        >
          <div
            className="relative"
            style={{ transform: "translate(12px, -50%)" }}
          >
            <dl className="bg-white border border-gray-border rounded-lg shadow-lg px-3 py-2 space-y-1.5 text-xs">
              {hoverTooltip.rows.map((row, index) => (
                <div
                  key={index}
                  className="flex items-start justify-between gap-3"
                >
                  <dt className="text-grey whitespace-nowrap capitalize">
                    {row.label}
                  </dt>
                  <dd className="text-dark font-medium tabular-nums text-right">
                    {row.value}
                  </dd>
                </div>
              ))}
            </dl>
            <div
              className="absolute top-1/2 -left-[6px] -translate-y-1/2 w-0 h-0"
              style={{
                borderTop: "6px solid transparent",
                borderBottom: "6px solid transparent",
                borderRight: "6px solid white",
              }}
            />
          </div>
        </div>
      ) : null}
    </div>
  );
};

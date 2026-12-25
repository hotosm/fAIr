import type {
  ExpressionSpecification,
  FillLayerSpecification,
  GeoJSONSource,
  LineLayerSpecification,
  Map,
  MapLibreEvent,
  PointLike,
} from "maplibre-gl";
import { boxSelectHandlers } from "@/components/map/setups/setup-maplibre";
import { PREDICTED_LAYER_STATUS_COLORS } from "@/config";
import { PredictedFeatureStatus } from "@/enums";
import { type RefObject, useEffect, useMemo, useState } from "react";
import { FeatureFeedbackPopup } from "@/features/feedback/components/feature-feedback-popup";
import type { FeatureFeedbackState } from "@/features/feedback/hooks/use-feature-feedback";
import {
  buildFeedbackOverlay,
  getFeatureAnchor,
} from "@/features/feedback/utils/feature-feedback";
import { FeatureVerdict } from "@/features/feedback/types";
import {
  buildClassColorExpression,
  type PredictionClassStyle,
} from "@/features/try-fair/utils/prediction-classes";

/** The predictions fill layer drawn by TryFairPredictionsLayer (polygon output). */
const PREDICTIONS_FILL_LAYER = "try-fair-predictions-fill";
const PREDICTION_LAYER_PREFIX = "try-fair-predictions";

/** Pointer travel (px) above which a press counts as a drag, not a click. */
const CLICK_TOLERANCE_PX = 5;

const SOURCE_ID = "try-fair-feature-feedback";

/** Design colours for marked features, shared with the Results card swatches. */
const VALID_COLOR =
  PREDICTED_LAYER_STATUS_COLORS[PredictedFeatureStatus.ACCEPTED];
const INVALID_COLOR =
  PREDICTED_LAYER_STATUS_COLORS[PredictedFeatureStatus.REJECTED];
/** Yellow, as QGIS shows selected features by default. */
const SELECTED_COLOR = "#FFFF00";
/** Selection over colour-coded classes, which may use yellow. */
const CLASS_SELECTED_COLOR = "#00FFFF";
/** --hot-fair-color-gray-disabled in styles/index.css. */
const REJECTED_GREY = "#A6A6A6";
/** Accepted no-data features, whose own grey would match rejected. */
const ACCEPTED_NODATA_OUTLINE = "#FFFFFF";
const FILL_LAYER = `${SOURCE_ID}-fill`;
const LINE_LAYER = `${SOURCE_ID}-line`;

type PaintValue = string | number | ExpressionSpecification;

const statusColor = (
  selected: PaintValue,
  valid: PaintValue,
  invalid: PaintValue,
): ExpressionSpecification => [
  "match",
  ["get", "status"],
  FeatureVerdict.VALID,
  valid,
  FeatureVerdict.INVALID,
  invalid,
  selected,
];

type FeedbackPaint = {
  fill: FillLayerSpecification["paint"] & object;
  line: LineLayerSpecification["paint"] & object;
};

/** Marks by hue, or by strength over colour-coded classes. */
export const feedbackPaint = (
  classStyle?: PredictionClassStyle | null,
): FeedbackPaint => {
  if (!classStyle?.colored) {
    return {
      fill: {
        "fill-color": statusColor(SELECTED_COLOR, VALID_COLOR, INVALID_COLOR),
        "fill-opacity": 0.25,
      },
      line: {
        "line-color": [
          "case",
          ["boolean", ["get", "selected"], false],
          SELECTED_COLOR,
          statusColor(SELECTED_COLOR, VALID_COLOR, INVALID_COLOR),
        ],
        "line-width": 2,
      },
    };
  }
  const classColor = buildClassColorExpression(classStyle);
  const nodataValues = classStyle.classes
    .filter((predictionClass) => predictionClass.nodata)
    .map((predictionClass) => predictionClass.value);
  const acceptedLine: ExpressionSpecification = nodataValues.length
    ? ([
        "match",
        ["get", classStyle.property!],
        nodataValues,
        ACCEPTED_NODATA_OUTLINE,
        classColor,
      ] as ExpressionSpecification)
    : classColor;
  return {
    fill: {
      "fill-color": statusColor(classColor, classColor, REJECTED_GREY),
      "fill-opacity": statusColor(0, 0.6, 0.7),
    },
    line: {
      "line-color": [
        "case",
        ["boolean", ["get", "selected"], false],
        CLASS_SELECTED_COLOR,
        statusColor(CLASS_SELECTED_COLOR, acceptedLine, REJECTED_GREY),
      ],
      "line-width": 3,
    },
  };
};

const removeOverlay = (map: Map) => {
  if (map.getLayer(LINE_LAYER)) map.removeLayer(LINE_LAYER);
  if (map.getLayer(FILL_LAYER)) map.removeLayer(FILL_LAYER);
  if (map.getSource(SOURCE_ID)) map.removeSource(SOURCE_ID);
};

type FeatureFeedbackLayerProps = {
  map: Map | null;
  /**
   * Element wrapping the map and its overlays. Clicks are read here rather
   * than via map.on("click") because the draggable grid's SVG drag surface
   * sits over the predictions and swallows the map's own click events.
   */
  containerRef: RefObject<HTMLElement | null>;
  predictions: GeoJSON.FeatureCollection | null;
  feedback: FeatureFeedbackState;
  /** Feedback is only offered while polygons are shown and nothing is running. */
  enabled: boolean;
  /** Advanced mode: Ctrl/Cmd+click toggles, Shift+click adds, Shift+drag adds a box. */
  multiSelect?: boolean;
  classStyle?: PredictionClassStyle | null;
};

/** Draws the marks and selection of `feedback` on `map`, above its predictions. */
const useFeedbackOverlay = (
  map: Map | null,
  predictions: GeoJSON.FeatureCollection | null,
  feedback: FeatureFeedbackState,
  enabled: boolean,
  classStyle?: PredictionClassStyle | null,
) => {
  const overlay = useMemo(
    () =>
      enabled
        ? buildFeedbackOverlay(
            predictions,
            feedback.verdicts,
            feedback.selectedIds,
          )
        : buildFeedbackOverlay(null, {}, []),
    [enabled, predictions, feedback.verdicts, feedback.selectedIds],
  );

  const paint = useMemo(() => feedbackPaint(classStyle), [classStyle]);

  // Draw / update the overlay, keeping it above the prediction layers (which
  // are re-added whenever the predictions change).
  useEffect(() => {
    if (!map || !map.getStyle()) return;

    const source = map.getSource(SOURCE_ID) as GeoJSONSource | undefined;
    if (source) {
      source.setData(overlay);
    } else {
      map.addSource(SOURCE_ID, { type: "geojson", data: overlay });
      map.addLayer({
        id: FILL_LAYER,
        type: "fill",
        source: SOURCE_ID,
        paint: paint.fill,
      });
      map.addLayer({
        id: LINE_LAYER,
        type: "line",
        source: SOURCE_ID,
        paint: paint.line,
      });
    }
    map.moveLayer(FILL_LAYER);
    map.moveLayer(LINE_LAYER);
  }, [map, overlay]);

  useEffect(() => {
    if (!map || !map.getLayer(FILL_LAYER)) return;
    map.setPaintProperty(FILL_LAYER, "fill-color", paint.fill["fill-color"]);
    map.setPaintProperty(
      FILL_LAYER,
      "fill-opacity",
      paint.fill["fill-opacity"],
    );
    map.setPaintProperty(LINE_LAYER, "line-color", paint.line["line-color"]);
    map.setPaintProperty(LINE_LAYER, "line-width", paint.line["line-width"]);
  }, [map, paint]);

  useEffect(() => {
    if (!map) return;
    // Prediction layers are re-added on some changes (e.g. the mapping mode).
    // Only those count: tile boundaries also keep themselves on top, and the
    // two would otherwise swap on every styledata.
    const keepAbovePredictions = () => {
      const order = map.getLayersOrder();
      const marks = order.indexOf(LINE_LAYER);
      if (marks === -1) return;
      const covered = order
        .slice(marks + 1)
        .some((id) => id.startsWith(PREDICTION_LAYER_PREFIX));
      if (!covered) return;
      map.moveLayer(FILL_LAYER);
      map.moveLayer(LINE_LAYER);
    };
    map.on("styledata", keepAbovePredictions);
    return () => {
      map.off("styledata", keepAbovePredictions);
      if (map.getStyle()) removeOverlay(map);
    };
  }, [map]);
};

/** The marks alone, on a map that takes no clicks (the swipe's other side). */
export const FeatureFeedbackOverlay = ({
  map,
  predictions,
  feedback,
  enabled,
  classStyle,
}: Pick<
  FeatureFeedbackLayerProps,
  "predictions" | "feedback" | "enabled" | "classStyle"
> & { map: Map | null }) => {
  useFeedbackOverlay(map, predictions, feedback, enabled, classStyle);
  return null;
};

/**
 * Lets the user click a predicted polygon and mark it valid or invalid.
 * Draws the selected, valid and invalid outlines on top of the predictions
 * and anchors the thumbs popup under the selected feature.
 */
export const FeatureFeedbackLayer = ({
  map,
  containerRef,
  predictions,
  feedback,
  enabled,
  multiSelect = false,
  classStyle,
}: FeatureFeedbackLayerProps) => {
  const {
    verdicts,
    selectedIds,
    isSaving,
    select,
    addToSelection,
    markSelected,
  } = feedback;
  const [popupPoint, setPopupPoint] = useState<{ x: number; y: number } | null>(
    null,
  );

  useFeedbackOverlay(map, predictions, feedback, enabled, classStyle);

  // Clicking a prediction selects it; clicking empty map clears selection.
  useEffect(() => {
    const container = containerRef.current;
    if (!map || !container || !enabled) {
      select(null);
      return;
    }

    let pressStart: { x: number; y: number } | null = null;

    const canvasPoint = (e: MouseEvent): [number, number] => {
      const rect = map.getCanvas().getBoundingClientRect();
      return [e.clientX - rect.left, e.clientY - rect.top];
    };
    const featureIds = (area: PointLike | [PointLike, PointLike]) =>
      map.getLayer(PREDICTIONS_FILL_LAYER)
        ? map
            .queryRenderedFeatures(area, { layers: [PREDICTIONS_FILL_LAYER] })
            .flatMap((hit) => (typeof hit.id === "number" ? [hit.id] : []))
        : [];

    // Only presses on the map canvas or the grid's SVG surface count — not
    // map controls, legends, or the feedback popup itself.
    const isMapSurface = (target: EventTarget | null) =>
      target instanceof Element &&
      !target.closest("[data-feature-feedback-popup]") &&
      (target === map.getCanvas() || target instanceof SVGElement);

    const handlePointerDown = (e: PointerEvent) => {
      pressStart = isMapSurface(e.target)
        ? { x: e.clientX, y: e.clientY }
        : null;
    };

    // MapLibre's Shift+drag box; a Shift+click without a drag ends as a cancel.
    const handleShiftClick = (e: MapLibreEvent<MouseEvent | KeyboardEvent>) => {
      // Escape during a drag also cancels, with no point to select.
      if (!(e.originalEvent instanceof MouseEvent)) return;
      addToSelection(featureIds(canvasPoint(e.originalEvent)).slice(0, 1));
    };
    if (multiSelect) {
      boxSelectHandlers.set(map, (corners) =>
        addToSelection(featureIds(corners)),
      );
      map.on("boxzoomcancel", handleShiftClick);
    }

    const handleClick = (e: MouseEvent) => {
      const start = pressStart;
      pressStart = null;
      if (!start || !isMapSurface(e.target)) return;
      // Ignore the click that ends a map pan or grid drag.
      const travel = Math.hypot(e.clientX - start.x, e.clientY - start.y);
      if (!(travel <= CLICK_TOLERANCE_PX)) return;

      const hit = featureIds(canvasPoint(e))[0];
      if (multiSelect && (e.metaKey || e.ctrlKey)) {
        if (hit !== undefined) addToSelection([hit], true);
        return;
      }
      select(hit ?? null);
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") select(null);
    };

    // Capture phase so the grid's stopPropagation on pointerdown can't hide it.
    container.addEventListener("pointerdown", handlePointerDown, true);
    container.addEventListener("click", handleClick, true);
    window.addEventListener("keydown", handleKeyDown);

    return () => {
      container.removeEventListener("pointerdown", handlePointerDown, true);
      container.removeEventListener("click", handleClick, true);
      window.removeEventListener("keydown", handleKeyDown);
      boxSelectHandlers.delete(map);
      map.off("boxzoomcancel", handleShiftClick);
    };
  }, [map, containerRef, enabled, multiSelect, select, addToSelection]);

  // Keep the popup pinned under the latest selected feature while the map moves.
  const anchorId = selectedIds[selectedIds.length - 1];
  const anchor = useMemo(
    () =>
      anchorId === undefined
        ? null
        : getFeatureAnchor(predictions?.features[anchorId]?.geometry),
    [predictions, anchorId],
  );
  const sharedVerdict = selectedIds.every(
    (id) => verdicts[id] === verdicts[selectedIds[0]],
  )
    ? verdicts[selectedIds[0]]
    : undefined;

  useEffect(() => {
    if (!map || !anchor || !enabled) {
      setPopupPoint(null);
      return;
    }
    const update = () => {
      const { x, y } = map.project(anchor);
      setPopupPoint({ x, y });
    };
    update();
    map.on("move", update);
    map.on("resize", update);
    return () => {
      map.off("move", update);
      map.off("resize", update);
    };
  }, [map, anchor, enabled]);

  if (!popupPoint || anchorId === undefined) return null;

  return (
    <FeatureFeedbackPopup
      x={popupPoint.x}
      y={popupPoint.y}
      verdict={sharedVerdict}
      isPending={isSaving}
      selectedCount={selectedIds.length}
      onClearSelection={() => select(null)}
      onVerdict={(verdict) => void markSelected(verdict)}
    />
  );
};

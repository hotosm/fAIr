import { MAP_LARGE_AREA_MAX_TILES, TMS_SOURCE_ID } from "@/config";
import { featureCollection, feature } from "@turf/helpers";
import intersect from "@turf/intersect";
import { RasterTileSource } from "maplibre-gl";
import { DrawingModes, ImagerySource, ModelType } from "@/enums";

import { useMapInstance } from "@/hooks/use-map-instance";
import { BBOX, Feature } from "@/types";
import {
  calculateGeoJSONArea,
  featureIsWithinBounds,
  getGeoJSONFeatureBounds,
  showErrorToast,
  showSuccessToast,
  showWarningToast,
  uuid4,
} from "@/utils";
import { GeoJSONStoreFeatures } from "terra-draw";
import { FeatureCollection } from "geojson";
import { GeoJSONSource } from "maplibre-gl";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTryFairParams } from "@/features/try-fair/hooks/use-try-fair-params";
import { resolveGeoJSONInputs } from "@/features/try-fair/api/model-input-sources";
import {
  errorText,
  getGeoJSONInputs,
} from "@/features/try-fair/utils/model-inputs";
import { fetchStageLabel } from "@/features/try-fair/utils/model-input-names";
import {
  MapLargeAreaRequest,
  useSubmitMapLargeArea,
} from "@/features/try-fair/api/map-large-area";
import { useStartMappingStore } from "@/features/try-fair/utils/start-mapping-store";
import { getModelImagery } from "@/features/try-fair/utils/common";
import {
  countBoundingBoxTiles,
  getTileZoomForResolution,
} from "@/features/try-fair/utils/tile-math";
import {
  AreaFromFile,
  parseAOIGeoJSON,
} from "@/features/try-fair/utils/aoi-file";

export type AOITab = "whole" | "draw" | "upload";

export const AOI_FILL_PAINT = { "fill-color": "#D73434", "fill-opacity": 0.25 };
export const AOI_OUTLINE_PAINT = { "line-color": "#D73434", "line-width": 3 };

const createFeatureFromBounds = (bounds: BBOX): Feature => {
  return {
    type: "Feature",
    id: uuid4(),
    properties: {
      mode: DrawingModes.POLYGON,
    },
    geometry: {
      type: "Polygon",
      coordinates: [
        [
          [bounds[0], bounds[1]],
          [bounds[2], bounds[1]],
          [bounds[2], bounds[3]],
          [bounds[0], bounds[3]],
          [bounds[0], bounds[1]],
        ],
      ],
    },
  };
};

interface UseMapLargeAreaOptions {
  isOpened: boolean;
  imageryBounds?: BBOX | null;
  /** The traced outline of the imagery, used for Whole imagery in place of its bbox. */
  imageryFootprint?: GeoJSON.MultiPolygon | null;
  /** Fully resolved tile URL from useTileservice – covers both demo and custom imagery. */
  tileServerURL?: string;
  onSubmit: () => void;
  closeDialog: () => void;
  /** An area dropped on the custom imagery, selected when the dialog opens. */
  initialArea?: AreaFromFile | null;
  /** The main map's view, framed when the imagery's extent is unknown. */
  viewBounds?: BBOX | null;
}

export const useMapLargeArea = ({
  isOpened,
  imageryBounds,
  imageryFootprint = null,
  tileServerURL,
  initialArea = null,
  viewBounds = null,
  onSubmit,
  closeDialog,
}: UseMapLargeAreaOptions) => {
  const { selectedImagery, currentModelType } = useStartMappingStore();
  const activeImageryBounds =
    imageryBounds ??
    (selectedImagery?.source === ImagerySource.OPEN_AERIAL_MAP
      ? selectedImagery.bounds
      : null);
  // Pass no bounds so drawing isn't constrained to the imagery extent — the
  // user can click/draw anywhere on the map.
  const { mapContainerRef, map, drawingMode, setDrawingMode, terraDraw } =
    useMapInstance(undefined, undefined, "red", null, activeImageryBounds);

  // Whole imagery needs a known extent within the Map Large Area limit.
  const hasImageryExtent = activeImageryBounds?.length === 4;
  const wholeArea = useMemo((): Feature | null => {
    if (imageryFootprint) {
      return {
        type: "Feature",
        id: uuid4(),
        properties: {},
        geometry: imageryFootprint,
      };
    }
    return hasImageryExtent
      ? createFeatureFromBounds(activeImageryBounds)
      : null;
  }, [imageryFootprint, hasImageryExtent, activeImageryBounds]);
  const { mutate: submitMapLargeArea, isPending: isSubmittingMapLargeArea } =
    useSubmitMapLargeArea();

  const {
    selectedModel,
    inferenceParams,
    resolution,
    confidence,
    inputImagery,
    parameterOverrides,
    inputSources,
  } = useTryFairParams();
  const zoom = getTileZoomForResolution(resolution);
  // The backend fetches every whole tile in the area, so a drawn or uploaded area is cut to the imagery.
  const requestGeometry = useCallback(
    (area: Feature, tab: AOITab) =>
      tab === "whole" || !imageryFootprint
        ? area.geometry
        : intersect(
            featureCollection([
              feature(area.geometry as GeoJSON.Polygon | GeoJSON.MultiPolygon),
              feature(imageryFootprint),
            ]),
          )?.geometry,
    [imageryFootprint],
  );
  const requestTileCount = useCallback(
    (area: Feature, tab: AOITab) => {
      const geometry = requestGeometry(area, tab);
      return geometry ? countBoundingBoxTiles(geometry, zoom) : 0;
    },
    [requestGeometry, zoom],
  );
  const isWholeAreaDisabled =
    !wholeArea ||
    countBoundingBoxTiles(wholeArea.geometry, zoom) > MAP_LARGE_AREA_MAX_TILES;
  const [isResolvingInputs, setIsResolvingInputs] = useState(false);
  const [fetchingInput, setFetchingInput] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<AOITab>("draw");
  const [selectedAOI, setSelectedAOI] = useState<Feature | null>(null);
  const [uploadedFileName, setUploadedFileName] = useState<string | null>(null);
  const [description, setDescription] = useState<string>("");

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const submitAbortRef = useRef<AbortController | null>(null);

  // Closing the dialog or leaving the page stops a submit still fetching its inputs.
  useEffect(() => {
    if (!isOpened) return;
    return () => submitAbortRef.current?.abort();
  }, [isOpened]);

  const triggerFileSelect = () => {
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
      fileInputRef.current.click();
    }
  };

  const frameImagery = useCallback(() => {
    const bounds = activeImageryBounds ?? viewBounds;
    if (!isOpened || !map || !bounds) return;
    map.resize();
    const frame: [number, number, number, number] = [
      bounds[0],
      bounds[1],
      bounds[2],
      bounds[3],
    ];
    map.fitBounds(frame, { padding: 40, maxZoom: 18, duration: 0 });
  }, [isOpened, map, activeImageryBounds, viewBounds]);

  useEffect(() => {
    if (!isOpened || !map) return;
    frameImagery();

    // Cap the map's minimum zoom at the imagery's own minzoom so users can't zoom
    // out past where the bounded raster has tiles — below it the imagery simply
    // disappears (large coastal scenes otherwise fit below it and show empty).
    // setMinZoom also lifts the current view up if the fit landed below it. The
    // AOI (including "whole imagery") comes from bounds, not the view, so this
    // only affects what the user sees. minzoom is known once the TileJSON loads.
    let applied = false;
    const lockMinZoom = (event: {
      sourceId?: string;
      isSourceLoaded?: boolean;
    }) => {
      if (applied || event.sourceId !== TMS_SOURCE_ID || !event.isSourceLoaded)
        return;
      const source = map.getSource(TMS_SOURCE_ID) as
        | RasterTileSource
        | undefined;
      if (typeof source?.minzoom !== "number") return;
      applied = true;
      map.setMinZoom(source.minzoom);
      frameImagery();
    };
    map.on("sourcedata", lockMinZoom);
    // On reopening, cached imagery may already be loaded and emit no new event.
    if (map.getSource(TMS_SOURCE_ID)) {
      lockMinZoom({
        sourceId: TMS_SOURCE_ID,
        isSourceLoaded: map.isSourceLoaded(TMS_SOURCE_ID),
      });
    }
    return () => {
      map.off("sourcedata", lockMinZoom);
      if (map.getStyle()) map.setMinZoom(undefined);
    };
  }, [map, isOpened, frameImagery, tileServerURL]);

  // Render selected AOI directly on MapLibre style layer for guaranteed visual rendering
  useEffect(() => {
    if (!map) return;

    const SOURCE_ID = "large-area-aoi-source";
    const FILL_LAYER_ID = "large-area-aoi-fill";
    const OUTLINE_LAYER_ID = "large-area-aoi-outline";

    const updateMapLayer = () => {
      const geojsonData: FeatureCollection = selectedAOI
        ? {
            type: "FeatureCollection",
            features: [selectedAOI as unknown as Feature],
          }
        : { type: "FeatureCollection", features: [] };

      const source = map.getSource(SOURCE_ID) as GeoJSONSource | undefined;

      if (source) {
        source.setData(geojsonData);
      } else {
        try {
          map.addSource(SOURCE_ID, {
            type: "geojson",
            data: geojsonData,
          });

          if (!map.getLayer(FILL_LAYER_ID)) {
            map.addLayer({
              id: FILL_LAYER_ID,
              type: "fill",
              source: SOURCE_ID,
              paint: AOI_FILL_PAINT,
            });
          }

          if (!map.getLayer(OUTLINE_LAYER_ID)) {
            map.addLayer({
              id: OUTLINE_LAYER_ID,
              type: "line",
              source: SOURCE_ID,
              paint: AOI_OUTLINE_PAINT,
            });
          }
        } catch {
          // Ignore source addition errors if map is unloading
        }
      }
    };

    // Existing GeoJSON sources can be updated while raster tiles are loading.
    // Waiting for styledata here can leave the old AOI on the retained map.
    if (map.getSource(SOURCE_ID) || map.isStyleLoaded()) {
      updateMapLayer();
    } else {
      map.once("styledata", updateMapLayer);
    }
    return () => {
      map.off("styledata", updateMapLayer);
    };
  }, [map, selectedAOI]);

  const clearTerraDraw = useCallback(() => {
    if (terraDraw) {
      try {
        const snapshot = terraDraw.getSnapshot();
        if (snapshot && snapshot.length > 0) {
          const ids = snapshot
            .map((f) => f.id)
            .filter((id): id is string | number => id !== undefined);
          if (ids.length > 0) {
            terraDraw.removeFeatures(ids);
          }
        }
        terraDraw.clear();
      } catch (err) {
        console.error("Failed to clear TerraDraw:", err);
      }
    }
  }, [terraDraw]);

  // Retain the map and its tiles, but start each request with a fresh form.
  useEffect(() => {
    if (isOpened) return;
    clearTerraDraw();
    setActiveTab("draw");
    setSelectedAOI(null);
    setUploadedFileName(null);
    setDescription("");
    setDrawingMode(DrawingModes.STATIC);
    if (fileInputRef.current) fileInputRef.current.value = "";
  }, [isOpened, clearTerraDraw, setDrawingMode]);

  // Handle Tab Switch
  const handleTabChange = useCallback(
    (tab: AOITab) => {
      if (tab === "whole" && isWholeAreaDisabled) return;
      // For upload tab, open the file picker immediately (within the user
      // gesture) so the browser doesn't block it. Cleanup runs after.
      if (tab === "upload") {
        triggerFileSelect();
      }

      setActiveTab(tab);
      setSelectedAOI(null);
      setUploadedFileName(null);
      setDrawingMode(DrawingModes.STATIC);
      clearTerraDraw();

      if (tab === "whole") {
        // Shown by the AOI layer like an uploaded area: Terra Draw takes no MultiPolygon.
        setSelectedAOI(wholeArea);
        if (activeImageryBounds && activeImageryBounds.length === 4) {
          if (map) {
            map.fitBounds(
              [
                activeImageryBounds[0],
                activeImageryBounds[1],
                activeImageryBounds[2],
                activeImageryBounds[3],
              ],
              {
                padding: 40,
                maxZoom: 18,
                essential: true,
              },
            );
          }
        }
      } else if (tab === "draw") {
        setDrawingMode(DrawingModes.POLYGON);
      }
    },
    [
      activeImageryBounds,
      clearTerraDraw,
      map,
      setDrawingMode,
      wholeArea,
      isWholeAreaDisabled,
    ],
  );

  // Resume drawing only while the modal is open.
  useEffect(() => {
    if (isOpened && activeTab === "draw") {
      setDrawingMode(DrawingModes.POLYGON);
    }
  }, [isOpened, activeTab, setDrawingMode]);

  // Runs after the drawing resume above; applied on opening only.
  const initialAreaRef = useRef(initialArea);
  initialAreaRef.current = initialArea;
  useEffect(() => {
    const area = initialAreaRef.current;
    if (!isOpened || !area) return;
    setActiveTab("upload");
    setUploadedFileName(area.fileName);
    setSelectedAOI(area.feature);
    setDrawingMode(DrawingModes.STATIC);
    map?.resize();
    map?.fitBounds(getGeoJSONFeatureBounds(area.feature), {
      padding: 40,
      maxZoom: 18,
      duration: 0,
    });
  }, [isOpened, map, setDrawingMode]);

  // TileJSON bounds and the imagery outline can arrive after the user selects the whole-imagery tab.
  useEffect(() => {
    if (isOpened && activeTab === "whole" && wholeArea) {
      setSelectedAOI(wholeArea);
    }
  }, [isOpened, activeTab, wholeArea]);

  // TerraDraw finish listener
  const handleDrawFinish = useCallback(() => {
    if (!terraDraw) return;
    const snapshot = terraDraw.getSnapshot() as Feature[];
    if (!snapshot || snapshot.length === 0) return;

    const latestFeature = snapshot[snapshot.length - 1];

    // Only a maximum limit applies to a Map Large Area request — there is no
    // minimum, and the area may extend beyond the imagery bounds.
    const drawnTiles = requestTileCount(latestFeature, "draw");
    if (drawnTiles > MAP_LARGE_AREA_MAX_TILES) {
      showWarningToast(
        `The area covers ${drawnTiles.toLocaleString()} tiles at zoom ${zoom}, more than the ${MAP_LARGE_AREA_MAX_TILES.toLocaleString()}-tile limit. Draw a smaller area or lower the resolution.`,
      );
      terraDraw.clear();
      setSelectedAOI(null);
      setDrawingMode(DrawingModes.POLYGON);
      return;
    }

    if (snapshot.length > 1) {
      terraDraw.removeFeatures(
        snapshot
          .slice(0, snapshot.length - 1)
          .map((f) => f.id)
          .filter((id): id is string | number => id !== undefined),
      );
    }

    setSelectedAOI(latestFeature);
    setDrawingMode(DrawingModes.STATIC);
  }, [activeImageryBounds, terraDraw, setDrawingMode, zoom, requestTileCount]);

  useEffect(() => {
    if (!terraDraw) return;

    const onFinish = () => {
      handleDrawFinish();
    };

    terraDraw.on("finish", onFinish);

    return () => {
      terraDraw.off("finish", onFinish);
    };
  }, [terraDraw, handleDrawFinish]);

  // Escape should stop an active drawing rather than bubble up and close the
  // modal. Intercept it in the capture phase while drawing is in progress.
  useEffect(() => {
    if (!isOpened) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (drawingMode !== DrawingModes.POLYGON) return;
      event.preventDefault();
      event.stopPropagation();
      clearTerraDraw();
      setSelectedAOI(null);
      setDrawingMode(DrawingModes.STATIC);
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [isOpened, drawingMode, clearTerraDraw, setDrawingMode]);

  // Handle uploaded GeoJSON file directly via native file picker
  const handleFileChange = async (
    event: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = event.target.files?.[0];
    if (!file) return;

    try {
      const uploadedFeature = parseAOIGeoJSON(await file.text());

      if (!uploadedFeature) {
        showErrorToast(
          undefined,
          `No valid Polygon feature found in ${file.name}.`,
        );
        return;
      }

      if (activeImageryBounds && activeImageryBounds.length === 4) {
        if (!featureIsWithinBounds(activeImageryBounds, uploadedFeature)) {
          showErrorToast(
            undefined,
            "The uploaded polygon is outside the imagery bounds. Please upload a polygon that lies within the imagery.",
          );
          return;
        }
      }

      const uploadedTiles = requestTileCount(uploadedFeature, "upload");
      if (uploadedTiles > MAP_LARGE_AREA_MAX_TILES) {
        showWarningToast(
          `The area covers ${uploadedTiles.toLocaleString()} tiles at zoom ${zoom}, more than the ${MAP_LARGE_AREA_MAX_TILES.toLocaleString()}-tile limit. Upload a smaller area or lower the resolution.`,
        );
        return;
      }

      if (terraDraw) {
        try {
          const snapshot = terraDraw.getSnapshot();
          if (snapshot && snapshot.length > 0) {
            const ids = snapshot
              .map((f) => f.id)
              .filter((id): id is string | number => id !== undefined);
            if (ids.length > 0) terraDraw.removeFeatures(ids);
          }
          terraDraw.clear();
        } catch {
          // ignore
        }
        terraDraw.addFeatures([uploadedFeature] as GeoJSONStoreFeatures[]);
      }

      setUploadedFileName(file.name);
      setSelectedAOI(uploadedFeature);
      setDrawingMode(DrawingModes.STATIC);

      if (map) {
        const bounds = getGeoJSONFeatureBounds(uploadedFeature);
        map.fitBounds(bounds, { padding: 40, maxZoom: 18, essential: true });
      }

      showSuccessToast(`Loaded area from ${file.name}.`);
    } catch {
      showErrorToast(
        undefined,
        `Failed to parse ${file.name}. Please select a valid GeoJSON file.`,
      );
    }
  };

  const handleClearArea = (e?: React.MouseEvent) => {
    if (e) {
      e.stopPropagation();
      e.preventDefault();
    }
    clearTerraDraw();
    setSelectedAOI(null);
    setUploadedFileName(null);
    setDrawingMode(DrawingModes.STATIC);
  };

  /**
   * Called by the floating draw button in the modal.
   * Clears any existing drawing and re-enables polygon drawing mode.
   */
  const handleEnableDrawing = useCallback(() => {
    clearTerraDraw();
    setSelectedAOI(null);
    setDrawingMode(DrawingModes.POLYGON);
  }, [clearTerraDraw, setDrawingMode]);

  const selectedTileCount = useMemo(
    () => (selectedAOI ? requestTileCount(selectedAOI, activeTab) : null),
    [selectedAOI, activeTab, requestTileCount],
  );
  const selectedSquareMeters = useMemo(() => {
    const geometry = selectedAOI && requestGeometry(selectedAOI, activeTab);
    return geometry
      ? calculateGeoJSONArea({ type: "Feature", properties: {}, geometry })
      : 0;
  }, [selectedAOI, activeTab, requestGeometry]);

  const handleSubmit = async () => {
    if (!selectedAOI || !description.trim() || !selectedModel) return;
    const geometry = requestGeometry(selectedAOI, activeTab);
    if (!geometry) {
      showWarningToast(
        "The area is outside the imagery. Choose an area on it.",
      );
      return;
    }

    // Extra dynamic inference parameters from STAC
    const extraParams: Record<string, unknown> = {};
    if (inferenceParams && inferenceParams.length > 0) {
      inferenceParams.forEach((param) => {
        if (param.key !== "confidence_threshold") {
          extraParams[param.key] = parameterOverrides[param.key] ?? param.value;
        }
      });
    }

    let imagery: Record<string, string>;
    try {
      imagery = getModelImagery(
        selectedModel,
        currentModelType === ModelType.DEMO
          ? (tileServerURL ?? "")
          : (selectedImagery?.tileUrl ?? ""),
        inputImagery,
      );
    } catch (error) {
      showErrorToast(error);
      return;
    }

    let geoJSONInputs: Record<string, string>;
    const controller = new AbortController();
    submitAbortRef.current = controller;
    setIsResolvingInputs(true);
    try {
      geoJSONInputs = await resolveGeoJSONInputs(
        getGeoJSONInputs(selectedModel),
        inputSources,
        getGeoJSONFeatureBounds({ ...selectedAOI, geometry }),
        controller.signal,
        (input, done) =>
          setFetchingInput(done ? null : fetchStageLabel(input.label)),
      );
    } catch (error) {
      if (!controller.signal.aborted)
        showErrorToast(
          error,
          errorText(error, "Couldn't fetch the model input. Try again."),
        );
      return;
    } finally {
      setIsResolvingInputs(false);
      setFetchingInput(null);
    }
    if (controller.signal.aborted) return;

    const payload: MapLargeAreaRequest = {
      model_stac_id: selectedModel.id,
      imagery,
      zoom,
      description: description,
      params: {
        confidence_threshold: confidence,
        ...extraParams,
        ...geoJSONInputs,
      },
      ...(activeTab === "whole" && !imageryFootprint
        ? { bbox: getGeoJSONFeatureBounds(selectedAOI) }
        : { geometry }),
    };

    submitMapLargeArea(payload, {
      onSuccess: () => {
        onSubmit();
        closeDialog();
      },
      onError: (err) => {
        showErrorToast(err);
      },
    });
  };

  return {
    mapContainerRef,
    map,
    drawingMode,
    setDrawingMode,
    terraDraw,
    activeTab,
    selectedAOI,
    uploadedFileName,
    fileInputRef,
    isSubmittingMapLargeArea: isSubmittingMapLargeArea || isResolvingInputs,
    submitStage:
      fetchingInput ??
      (isResolvingInputs
        ? "Fetching"
        : isSubmittingMapLargeArea
          ? "Sending"
          : null),
    description,
    setDescription,
    handleTabChange,
    handleFileChange,
    handleClearArea,
    handleEnableDrawing,
    handleSubmit,
    isWholeAreaDisabled,
    hasImageryExtent,
    frameImagery,
    zoom,
    selectedTileCount,
    selectedSquareMeters,
  };
};

import { useEffect, useMemo, useRef, useState } from "react";
import { SHOELACE_SIZES, TileServiceType } from "@/enums";
import { BBOX, Feature } from "@/types";
import { getTileServerRegex } from "@/utils";
import { XYZTileServerInput } from "@/components/shared/form/xyz-tile-server-input";
import { useMapInstance } from "@/hooks/use-map-instance";
import { MapComponent } from "@/components/map";
import { MapIcon } from "@/components/ui/icons";
import { GeoJSONSource } from "maplibre-gl";
import { LocationSearch } from "./location-search";
import {
  AreaFromFile,
  parseAOIGeoJSON,
} from "@/features/try-fair/utils/aoi-file";
import { AOI_OUTLINE_PAINT } from "@/features/try-fair/hooks/use-map-large-area";
import { getGeoJSONFeatureBounds, showErrorToast } from "@/utils";

export type AppliedCustomImagery = {
  tileUrl: string;
  tileServiceType: TileServiceType;
  bounds: BBOX | null;
  /** An area file dropped on the preview: it frames the imagery and becomes the larger area request. */
  area?: AreaFromFile | null;
};

/**
 * Custom Imagery tab of the imagery/location dialog: tile service type + tile
 * server URL (via the shared XYZTileServerInput). The map below
 * previews the tiles live as soon as the URL is valid (MapComponent's
 * TileServiceLayer adds the layer and frames the imagery from its TileJSON).
 * The dialog's header button applies the imagery the form reports through `onChange`.
 */
export const CustomImageryForm = ({
  expanded = false,
  applied,
  area,
  onChange,
}: {
  expanded?: boolean;
  applied: AppliedCustomImagery | null;
  /** Framed when the applied imagery has no bounds, as tile URLs don't say where they cover. */
  area?: BBOX | null;
  onChange: (imagery: AppliedCustomImagery | null) => void;
}) => {
  const { mapContainerRef, map } = useMapInstance(false, false);

  const [tileServiceType, setTileServiceType] = useState<TileServiceType>(
    applied?.tileServiceType ?? TileServiceType.XYZ,
  );
  const [tileServerURL, setTileServerURL] = useState<string>(
    applied?.tileUrl ?? "",
  );

  const [droppedArea, setDroppedArea] = useState<AreaFromFile | null>(null);
  const [placePicked, setPlacePicked] = useState(false);

  const handleDrop = async (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    const file = event.dataTransfer.files[0];
    if (!file) return;
    let feature: Feature | null;
    try {
      feature = parseAOIGeoJSON(await file.text());
    } catch (error) {
      // Not JSON: say so and keep the current view.
      showErrorToast(
        error,
        `Failed to parse ${file.name}. Please select a valid GeoJSON file.`,
      );
      return;
    }
    if (!feature) {
      showErrorToast(
        undefined,
        `No valid Polygon feature found in ${file.name}.`,
      );
      return;
    }
    setDroppedArea({ feature, fileName: file.name });
    map?.fitBounds(getGeoJSONFeatureBounds(feature), { padding: 40 });
  };

  useEffect(() => {
    if (!map || !droppedArea) return;
    const draw = () => {
      const source = map.getSource("dropped-area") as GeoJSONSource | undefined;
      if (source) return source.setData(droppedArea.feature);
      map.addSource("dropped-area", {
        type: "geojson",
        data: droppedArea.feature,
      });
      map.addLayer({
        id: "dropped-area-outline",
        type: "line",
        source: "dropped-area",
        paint: AOI_OUTLINE_PAINT,
      });
    };
    // isStyleLoaded() is false while raster tiles load, so wait for styledata then.
    if (map.getSource("dropped-area") || map.isStyleLoaded()) draw();
    else map.once("styledata", draw);
    return () => {
      map.off("styledata", draw);
    };
  }, [map, droppedArea]);

  const searchOverlay = (
    <div className="absolute top-3 left-3 right-3 z-10 flex justify-center sm:top-4">
      <LocationSearch
        onPick={(result) => {
          // A picked place replaces a dropped area as where the imagery is.
          setDroppedArea(null);
          setPlacePicked(true);
          map?.fitBounds(result.bbox as BBOX, { padding: 40 });
        }}
        onClear={() => undefined}
        onQueryChange={() => undefined}
      />
    </div>
  );

  // Validity is derived straight from the URL + type, so it updates on every
  // keystroke (the previous approach read the web component's validity one tick
  // late, which made the preview feel unresponsive until the field was cleared).
  const isValid = useMemo(() => {
    const url = tileServerURL.trim();
    const valid =
      url.length > 0 && getTileServerRegex(tileServiceType).test(url);
    return {
      valid,
      message:
        valid || url.length === 0 ? "" : "Enter a valid tile server URL.",
    };
  }, [tileServerURL, tileServiceType]);

  // Reopens on the applied imagery where it was, as the dialog's other tabs do.
  // Framed once per map: the form remounts for other applied imagery.
  const frameRef = useRef(applied ? (applied.bounds ?? area ?? null) : null);
  useEffect(() => {
    const frame = frameRef.current;
    if (map && frame) map.fitBounds(frame, { animate: false, padding: 20 });
  }, [map]);

  useEffect(() => {
    if (!isValid.valid) {
      onChange(null);
      return;
    }
    const report = () => {
      // TMS URLs carry no extent: the preview viewport counts only after a place search.
      const b = map?.getBounds();
      const bounds: BBOX | null = droppedArea
        ? getGeoJSONFeatureBounds(droppedArea.feature)
        : b
          ? tileServiceType === TileServiceType.TMS && !placePicked
            ? null
            : [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()]
          : null;
      onChange({
        tileUrl: tileServerURL,
        tileServiceType,
        bounds,
        area: droppedArea,
      });
    };
    report();
    map?.on("moveend", report);
    return () => {
      map?.off("moveend", report);
    };
  }, [
    map,
    isValid.valid,
    tileServerURL,
    tileServiceType,
    droppedArea,
    placePicked,
    onChange,
  ]);

  if (!expanded) {
    return (
      <div className="flex flex-col gap-2 h-full">
        <XYZTileServerInput
          tileServerURL={tileServerURL}
          setTileServerURL={setTileServerURL}
          tileServiceType={tileServiceType}
          setTileServiceType={setTileServiceType}
          isValid={isValid}
          variant="vertical"
          size={SHOELACE_SIZES.MEDIUM}
          useAlert={false}
        />

        {/* The preview map stays mounted; the empty state overlays it until the
          URL is valid, so the map instance is never torn down. */}
        <div
          className="relative flex-1 h-[400px] md:min-h-[620px] rounded-[18px] overflow-hidden w-full z-10"
          onDragOver={(event) => event.preventDefault()}
          onDrop={handleDrop}
        >
          <MapComponent
            map={map}
            mapContainerRef={mapContainerRef}
            tileServiceURL={isValid.valid ? tileServerURL : undefined}
            zoomControls={false}
          />
          {isValid.valid && searchOverlay}
          {!isValid.valid && (
            <div className="absolute inset-0">
              <CustomImageEmptyState />
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="imagery-custom">
      <div className="imagery-custom__form">
        <div className="p-4 lg:p-6 border-b border-gray-border shrink-0">
          <h3 className="text-dark font-semibold">Add your own imagery</h3>
        </div>
        <div className="flex-1 min-h-0 overflow-y-auto p-4 lg:p-6">
          <XYZTileServerInput
            tileServerURL={tileServerURL}
            setTileServerURL={setTileServerURL}
            tileServiceType={tileServiceType}
            setTileServiceType={setTileServiceType}
            isValid={isValid}
            variant="horizontal"
            size={SHOELACE_SIZES.MEDIUM}
            useAlert={false}
          />
        </div>
      </div>

      {/* The preview map stays mounted; the empty state overlays it until the
          URL is valid, so the map instance is never torn down. */}
      <div
        className="imagery-custom__map"
        onDragOver={(event) => event.preventDefault()}
        onDrop={handleDrop}
      >
        <MapComponent
          map={map}
          mapContainerRef={mapContainerRef}
          tileServiceURL={isValid.valid ? tileServerURL : undefined}
          zoomControls={false}
        />
        {isValid.valid && searchOverlay}
        {!isValid.valid && (
          <div className="absolute inset-0">
            <CustomImageEmptyState />
          </div>
        )}
      </div>
    </div>
  );
};

const CustomImageEmptyState = () => (
  <div className="bg-off-white flex-col h-full flex justify-center space-y-2 items-center p-6 text-center">
    <MapIcon className="size-6" />
    <h4 className="text-sm font-medium">No Imagery to preview</h4>
    <p className="text-dark text-xs">
      Once all fields are populated correctly, the imagery will be displayed
      here
    </p>
  </div>
);

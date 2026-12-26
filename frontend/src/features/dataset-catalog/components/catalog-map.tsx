import bbox from "@turf/bbox";
import { type GeoJSONSource, Map, Marker, Popup } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router-dom";
import { FitToBounds, MapButtons } from "@/components/map";
import { FilledLocationIcon } from "@/components/ui/icons";
import { ToolTipPlacement } from "@/enums";
import { LocateGridIcon } from "@/components/ui/icons/locate-grid-icon";
import { FullScreenButton } from "@/features/dataset-catalog/components/full-screen-button";
import { usePageScrollOverMap } from "@/features/dataset-catalog/hooks/use-page-scroll-over-map";
import type { CatalogKind, MapPoints } from "@/features/dataset-catalog/types";
import {
  CLUSTER_OPACITY,
  clusterLayers,
  zoomToCluster,
} from "@/features/dataset-catalog/utils/clusters";
import { entryPath, kindNoun } from "@/features/dataset-catalog/utils/entries";
import { useMapStore } from "@/store/map-store";

const BASEMAP = "https://map-style.hotosm.org/style.json";
const SOURCE = "catalog-points";
const CLUSTERS = "catalog-clusters";
const POINTS = `${CLUSTERS}-point`;

/** Fades the clusters so the selected dataset's pin stands out from them. */
const setClusterOpacity = (map: Map, opacity: number) => {
  map.setPaintProperty(CLUSTERS, "circle-opacity", opacity);
  map.setPaintProperty(POINTS, "circle-opacity", opacity);
};

const showAll = (
  map: Map,
  points: MapPoints<GeoJSON.Point>,
  duration: number,
) => {
  if (!points.features.length) return;
  map.fitBounds(bbox(points) as [number, number, number, number], {
    padding: { top: 50, bottom: 50, left: 50, right: 70 },
    maxZoom: 9,
    duration,
  });
};

type CatalogMapProps = {
  kind: CatalogKind;
  points: MapPoints<GeoJSON.Point>;
  selectedId: number | null;
  onSelect: (id: number | null) => void;
};

export const CatalogMap = ({
  kind,
  points,
  selectedId,
  onSelect,
}: CatalogMapProps) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const popupRef = useRef<Popup | null>(null);
  const markerRef = useRef<Marker | null>(null);
  const [map, setMap] = useState<Map | null>(null);
  const setZoom = useMapStore((state) => state.setZoom);
  const [popupNode] = useState(() => document.createElement("div"));
  const [pinNode] = useState(() => document.createElement("div"));
  usePageScrollOverMap(map);

  useEffect(() => {
    const instance = new Map({
      container: containerRef.current!,
      style: BASEMAP,
      center: [20, 10],
      zoom: 0.8,
      dragRotate: false,
      pitchWithRotate: false,
      cooperativeGestures: true,
    });
    instance.on("zoomend", () => setZoom(Math.floor(instance.getZoom())));
    popupRef.current = new Popup({
      closeButton: false,
      focusAfterOpen: false,
      offset: {
        center: [0, 0],
        top: [0, 6],
        "top-left": [0, 6],
        "top-right": [0, 6],
        bottom: [0, -34],
        "bottom-left": [0, -34],
        "bottom-right": [0, -34],
        left: [16, -18],
        right: [-16, -18],
      },
    });
    popupRef.current.setDOMContent(popupNode);
    markerRef.current = new Marker({ element: pinNode, anchor: "bottom" });
    instance.on("load", () => {
      instance.addSource(SOURCE, {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
        cluster: true,
        clusterRadius: 35,
      });
      clusterLayers(CLUSTERS, SOURCE).forEach((layer) =>
        instance.addLayer(layer),
      );
      setMap(instance);
    });
    return () => instance.remove();
  }, [popupNode, pinNode, setZoom]);

  useEffect(() => {
    if (!map) return;
    const pointer = () => (map.getCanvas().style.cursor = "pointer");
    const reset = () => (map.getCanvas().style.cursor = "");
    const subscriptions = [
      map.on("click", (event) => {
        const [hit] = map.queryRenderedFeatures(event.point, {
          layers: [POINTS, CLUSTERS],
        });
        if (!hit) return onSelect(null);
        if (hit.layer.id === POINTS) return onSelect(Number(hit.properties.id));
        void zoomToCluster(map, hit);
      }),
      ...[POINTS, CLUSTERS].flatMap((layer) => [
        map.on("mouseenter", layer, pointer),
        map.on("mouseleave", layer, reset),
      ]),
    ];
    return () => subscriptions.forEach((each) => each.unsubscribe());
  }, [map, onSelect]);

  useEffect(() => {
    if (!map) return;
    map.getSource<GeoJSONSource>(SOURCE)!.setData(points);
    showAll(map, points, 0);
  }, [map, points]);

  const selected = points.features.find(
    ({ properties }) => properties.id === selectedId,
  );

  useEffect(() => {
    if (!map) return;
    if (!selected) return;
    const position = selected.geometry.coordinates as [number, number];
    const marker = markerRef.current!.setLngLat(position).addTo(map);
    const popup = popupRef.current!.setLngLat(position).addTo(map);
    if (!map.getBounds().contains(position))
      map.easeTo({ center: position, duration: 300 });
    setClusterOpacity(map, 0.35);
    return () => {
      marker.remove();
      popup.remove();
      if (map.getStyle()) setClusterOpacity(map, CLUSTER_OPACITY);
    };
  }, [map, selected]);

  return (
    <figure className="relative size-full">
      <div
        ref={containerRef}
        role="region"
        aria-label={`Map of the listed ${kindNoun(kind, 2)}`}
        className="size-full"
      />
      {map && (
        <MapButtons map={map}>
          <FitToBounds
            map={map}
            bounds={null}
            onClick={() => showAll(map, points, 300)}
            tooltipContent={`Show all ${kindNoun(kind, 2)}`}
            placement={ToolTipPlacement.RIGHT}
            rounded={false}
            BoundsIcon={<LocateGridIcon className="size-5" />}
            buttonClassName="size-8 p-1.5 flex items-center justify-center border-0 border-b border-[#E4E4E4] text-dark"
          />
          <FullScreenButton />
        </MapButtons>
      )}
      {createPortal(
        selected && (
          <Link
            to={entryPath({ kind, id: selected.properties.id })}
            className="block max-w-[220px] px-3 py-2 font-archivo text-sm font-medium text-dark hover:text-primary"
          >
            <span className="font-normal text-grey">
              #{selected.properties.id}
            </span>{" "}
            {selected.properties.title}
          </Link>
        ),
        popupNode,
      )}
      {createPortal(
        <FilledLocationIcon
          aria-hidden
          className="h-8 overflow-visible stroke-white text-dark drop-shadow-md"
        />,
        pinNode,
      )}
    </figure>
  );
};

import { DrawingModes } from "@/enums";
import { Feature } from "@/types";
import { uuid4 } from "@/utils";
import { Polygon } from "geojson";

/** An area read from a GeoJSON file, with the file's name to show for it. */
export type AreaFromFile = { feature: Feature; fileName: string };

/** The first Polygon or MultiPolygon in GeoJSON text, or null; throws on invalid JSON. */
export const parseAOIGeoJSON = (text: string): Feature | null => {
  const parsed = JSON.parse(text);
  const isPolygon = (g?: { type?: string }) =>
    g?.type === "Polygon" || g?.type === "MultiPolygon";
  const found: Feature | undefined =
    parsed.type === "FeatureCollection"
      ? parsed.features?.find((f: Feature) => isPolygon(f.geometry))
      : parsed.type === "Feature" && isPolygon(parsed.geometry)
        ? parsed
        : isPolygon(parsed)
          ? { type: "Feature", properties: {}, geometry: parsed as Polygon }
          : undefined;
  if (!found) return null;
  return {
    type: "Feature",
    id: found.id || uuid4(),
    properties: { ...found.properties, mode: DrawingModes.POLYGON },
    geometry: found.geometry,
  };
};

import type { FairPreview, ModelInput } from "@/features/try-fair/api/stac";
import type {
  CountryResult,
  OAMImageryItem,
} from "@/features/try-fair/api/hot-imagery";
import { formatGsd } from "@/features/try-fair/utils/common";
import { extractDatePart } from "@/utils";
import type {
  GeometryType,
  OSMTags,
} from "@/features/try-fair/utils/model-inputs";

export type GeoJSONInputNames = {
  label: string;
  noun: string;
  items: string;
};

export type GeoJSONSourceName =
  | { source: "raw-data" | "postpass" | "link" | "file" }
  | { source: "map-request"; id: number };

const IMAGERY_BY_NAME: Record<string, string> = {
  pre: "Imagery before the event",
  post: "Imagery after the event",
};

const readable = (key: string) => key.replace(/[_-]+/g, " ").trim();

export const upperFirst = (text: string) =>
  `${text.charAt(0).toUpperCase()}${text.slice(1)}`;

// Acronyms such as "SAR" keep their case.
export const lowerFirst = (text: string) =>
  /^[A-Z]{2}/.test(text)
    ? text
    : `${text.charAt(0).toLowerCase()}${text.slice(1)}`;

/** The stage shown while an input is fetched, such as "Fetching building footprints". */
export const fetchStageLabel = (label: string): string =>
  `Fetching ${lowerFirst(label)}`;

export const imageryInputLabel = (
  input: Pick<ModelInput, "name" | "description">,
  imageryInputCount: number,
): string => {
  if (imageryInputCount === 1) return "Imagery";
  if (input.description && input.description.length <= 40)
    return input.description;
  return (
    IMAGERY_BY_NAME[input.name] ?? `${upperFirst(readable(input.name))} imagery`
  );
};

/** "Imagery before the event" reads "before imagery" in the sidebar. */
export const imageryInputShortName = (label: string): string => {
  const when = label.match(/^imagery (before|after)\b/i)?.[1];
  return when ? `${when.toLowerCase()} imagery` : lowerFirst(label);
};

const isBuildingTag = (key: string) =>
  key === "building" || key.endsWith(":building");

export const geoJSONInputNames = (
  paramKey: string,
  geometryType: GeometryType | null,
  osmTags: OSMTags,
): GeoJSONInputNames => {
  const name = readable(paramKey.replace(/_geojson_uri$/, ""));
  const tagKeys = Object.keys(osmTags);
  const isBuildings =
    name === "buildings" ||
    (geometryType === "polygon" &&
      tagKeys.length > 0 &&
      tagKeys.every(isBuildingTag));
  if (isBuildings)
    return {
      label: "Building footprints",
      noun: "footprints",
      items: "footprints",
    };
  return {
    label: upperFirst(name),
    noun: name,
    items: name.endsWith("s") ? name : "features",
  };
};

export const geoJSONSourceSummary = (
  names: GeoJSONInputNames,
  source: GeoJSONSourceName,
): string => {
  switch (source.source) {
    case "raw-data":
      return `OpenStreetMap ${names.noun}`;
    case "postpass":
      return `OpenStreetMap ${names.noun} (Postpass)`;
    case "map-request":
      return `${names.noun} from map request #${source.id}`;
    case "link":
      return `${names.noun} from a link`;
    case "file":
      return `${names.noun} from a file`;
  }
};

export const modelInputSubtext = ({
  imagerySource,
  otherImagery,
  geoJSON,
}: {
  imagerySource: string;
  otherImagery: string[];
  geoJSON: { names: GeoJSONInputNames; source: GeoJSONSourceName }[];
}): string => {
  const others = [
    ...otherImagery.map(imageryInputShortName),
    ...geoJSON.map(({ names, source }) => geoJSONSourceSummary(names, source)),
  ];
  return others.length > 0 ? `+ ${others.join(", ")}` : imagerySource;
};

/** "Vantor WorldView-2, 8 September 2026 (OpenAerialMap)" reads "Vantor WorldView-2". */
export const shortImageryTitle = (title: string): string =>
  title
    .replace(/\s*\([^)]*\)\s*$/, "")
    .replace(/,\s*\d{1,2} [A-Z][a-z]+ \d{4}$/, "")
    .trim() || title;

export const imagerySourceName = (title: string): string | null =>
  title.match(/\(([^)]+)\)\s*$/)?.[1] ?? null;

/** Title and detail parts (place, provider, date, resolution) of a sample's imagery row. */
export const sampleImageryRow = (
  preview: FairPreview | undefined,
  item: OAMImageryItem | null,
): { title: string; details: string[] } => {
  const place = preview?.place?.name;
  const title =
    preview?.imagery.name ?? place ?? item?.title ?? "Sample imagery";
  const details = [
    ...(place && !title.includes(place) ? [place] : []),
    ...(item?.provider && !title.includes(item.provider)
      ? [item.provider]
      : []),
    ...(item?.acquiredAt ? [extractDatePart(item.acquiredAt)] : []),
    ...(item && item.gsd != null ? [formatGsd(item.gsd)] : []),
  ];
  return { title, details };
};

/** Title and details of a custom imagery row, from the place its area geocodes to. */
export const customImageryRow = ({
  place,
  country,
}: CountryResult): { title: string; details: string[] } => ({
  title: place,
  details: [...(country !== place ? [country] : []), "Custom"],
});

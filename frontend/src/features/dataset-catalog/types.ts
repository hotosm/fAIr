import type { TaskName } from "@/components/shared/task-label";
import type { StacProvider } from "@/features/try-fair/api/stac";
import type { BBOX, TOfflinePrediction } from "@/types";

export type CatalogKind = "training" | "predictions";
export type FeatureShape = "Points" | "Lines" | "Polygons";

export type StacAsset = {
  href: string;
  type?: string;
  title?: string;
  roles?: string[];
  "table:row_count"?: number;
  "proj:shape"?: [height: number, width: number];
};

/** `license` is on links to imagery the catalog has no license for, as its owner stated it. */
export type StacLink = { rel: string; href: string; license?: string };

export type DatasetStacItem = {
  description?: string;
  bbox?: BBOX;
  geometry: GeoJSON.Geometry;
  assets: Record<string, StacAsset>;
  properties: {
    version: string;
    license?: string;
    providers?: StacProvider[];
    gsd?: number;
    "label:tasks"?: string[];
    "label:classes"?: { name: string | null; classes: string[] }[];
    "fair:chip_count"?: number;
    keywords?: string[];
    /** `name` is the nearest city, when one is close. */
    "fair:location"?: { name?: string; country_code: string };
    "fair:labels_outside_imagery"?: number;
    "label:properties"?: string[] | null;
  };
  links?: StacLink[];
};

export type DatasetRow = {
  id: number;
  stac_id: string;
  title: string;
  imagery: Record<string, string>;
  category: string;
  visibility: "private" | "public";
  user: { osm_id: number; username: string };
  star_count: number;
  is_starred: boolean;
  is_pinned: boolean;
  models_count: number;
  created_at: string;
  assets: { labels: string };
  stac: DatasetStacItem;
};

export type PredictionRow = TOfflinePrediction & {
  stac_id: string;
  star_count: number;
  is_starred: boolean;
  is_pinned: boolean;
};

export type CatalogEntry = {
  kind: CatalogKind;
  id: number;
  stacId: string;
  title: string;
  category?: string;
  isPrivate: boolean;
  isPinned: boolean;
  isStarred: boolean;
  starCount: number;
  /** The dataset's producers, or the account that added it. */
  madeBy: string;
  createdAt: string;
  /** Labels or detected features; null when the item doesn't record it. */
  count: number | null;
  geometry: GeoJSON.Geometry | null;
  hashtags: string[];
  /** The image the features are drawn on: the latest one of a before and after pair. */
  imageryUrl?: string;
  beforeImageryUrl?: string;
  /** The dataset's own copies of these images, as `pmtiles://` links. */
  savedImagery?: Pick<CatalogEntry, "imageryUrl" | "beforeImageryUrl">;
  thumbnailUrl?: string;
  links?: StacLink[];
  overlay?: { url: string; layer: "labels" | "predictions" };
  geojsonUrl?: string;
  shape?: FeatureShape;
  task?: TaskName;
  description?: string;
  tileCount?: number;
  /** Metres per pixel. */
  gsd?: number;
  /** Height and width of one tile, in pixels. */
  tileShape?: [height: number, width: number];
  zoom?: number;
  /** Its repository there, which may still be private. */
  huggingFaceUrl?: string;
  modelStacId?: string;
  modelTitle?: string;
};

export type CatalogPageResult = { count: number; entries: CatalogEntry[] };

type PointProperties = { id: number; title: string; category: string | null };

export type MapPoints<
  TGeometry extends GeoJSON.Point | null = GeoJSON.Point | null,
> = GeoJSON.FeatureCollection<TGeometry, PointProperties>;

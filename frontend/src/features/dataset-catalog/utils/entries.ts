import { taskName } from "@/components/shared/task-label";
import { getModelUsed } from "@/features/user-profile/components/overview/map-request-fields";
import type {
  CatalogEntry,
  CatalogKind,
  DatasetRow,
  FeatureShape,
  PredictionRow,
} from "@/features/dataset-catalog/types";
import { APPLICATION_ROUTES } from "@/constants/routes";
import { BASE_API_URL, STAC_CATALOG_API_URL } from "@/config";
import { API_ENDPOINTS } from "@/services";

export const HUGGING_FACE_DATASETS = "https://huggingface.co/datasets/";

const SHAPES: Record<string, FeatureShape> = {
  point: "Points",
  line: "Lines",
  linestring: "Lines",
  polygon: "Polygons",
};

export const shapeName = (
  geometryTypes: string[] = [],
): FeatureShape | undefined =>
  geometryTypes.map((type) => SHAPES[type]).find(Boolean);

/** Absolute, since these links are also pasted into QGIS and Python. */
export const datasetFileUrl = (id: number, name: string): string =>
  absoluteApiUrl(`${API_ENDPOINTS.GET_TRAINING_DATASETS_V2}${id}/${name}`);

export const predictionFileUrl = (id: number, name: string): string =>
  absoluteApiUrl(`${API_ENDPOINTS.GET_AI_PREDICTIONS}${id}/${name}`);

/** The permanent link needs a sign-in header for a private dataset; the presigned one doesn't. */
export const labelsGeojsonUrl = (dataset: DatasetRow): string =>
  dataset.visibility === "public"
    ? datasetFileUrl(dataset.id, "labels.geojson")
    : dataset.assets.labels;

const HASHTAG = /(^|\s)#[\p{L}\p{N}_]+/gu;

const hashtagsIn = (text = ""): string[] => [
  ...new Set(
    (text.match(HASHTAG) ?? []).map((tag) => tag.trim().toLowerCase()),
  ),
];

const withoutHashtags = (text = ""): string =>
  text.replace(HASHTAG, "").replace(/\s+/g, " ").trim();

/** `pre` is the input name of the image from before an event. */
const imageryPair = (imagery: Record<string, string>) => {
  const { pre, ...others } = imagery;
  const [latest] = Object.values(others);
  return latest
    ? { imageryUrl: latest, beforeImageryUrl: pre }
    : { imageryUrl: pre };
};

const savedImagery = ({ imagery, stac: { assets } }: DatasetRow) => {
  const names = Object.keys(imagery);
  const copies = names.map((name) => [
    name,
    assets[names.length > 1 ? `imagery_pmtiles_${name}` : "imagery_pmtiles"]
      ?.href,
  ]);
  return copies.every(([, href]) => href)
    ? imageryPair(
        Object.fromEntries(
          copies.map(([name, href]) => [name, `pmtiles://${href}`]),
        ),
      )
    : undefined;
};

const absoluteApiUrl = (path: string) =>
  new URL(path, new URL(BASE_API_URL, window.location.origin)).href;

export const labelCount = (dataset: DatasetRow): number | null =>
  dataset.stac.assets.labels_parquet?.["table:row_count"] ?? null;

export const datasetEntry = (dataset: DatasetRow): CatalogEntry => {
  const { assets, properties, description, links = [] } = dataset.stac;
  // The files of a private dataset need a signed-in request, which a map can't make.
  const isPublic = dataset.visibility === "public";
  return {
    kind: "training",
    id: dataset.id,
    stacId: dataset.stac_id,
    title: dataset.title,
    category: dataset.category,
    isPrivate: dataset.visibility === "private",
    isPinned: dataset.is_pinned,
    isStarred: dataset.is_starred,
    starCount: dataset.star_count,
    username: dataset.user.username,
    createdAt: dataset.created_at,
    count: labelCount(dataset),
    geometry: dataset.stac.geometry,
    hashtags: hashtagsIn(description),
    ...imageryPair(dataset.imagery),
    savedImagery: isPublic ? savedImagery(dataset) : undefined,
    thumbnailUrl: isPublic ? assets.thumbnail?.href : undefined,
    overlay:
      isPublic && assets.labels_pmtiles
        ? { url: assets.labels_pmtiles.href, layer: "labels" }
        : undefined,
    geojsonUrl: labelsGeojsonUrl(dataset),
    shape: shapeName([properties["fair:geometry_type"] ?? ""]),
    task: taskName(properties["label:tasks"]),
    description: withoutHashtags(description),
    tileCount: properties["fair:chip_count"],
    gsd: properties.gsd,
    tileShape: Object.values(assets).find((asset) => asset["proj:shape"])?.[
      "proj:shape"
    ],
    links,
    huggingFaceUrl: links.find(
      ({ rel, href }) =>
        rel === "alternate" && href.startsWith(HUGGING_FACE_DATASETS),
    )?.href,
  };
};

export const predictionEntry = (prediction: PredictionRow): CatalogEntry => ({
  kind: "predictions",
  id: prediction.id,
  stacId: prediction.stac_id,
  title: withoutHashtags(prediction.description) || "Map request",
  category: prediction.category,
  isPrivate: prediction.visibility === "private",
  isPinned: prediction.is_pinned,
  isStarred: prediction.is_starred,
  starCount: prediction.star_count,
  username: prediction.user.username,
  createdAt: prediction.submitted_at,
  count: prediction.feature_count,
  geometry: prediction.geometry,
  hashtags: hashtagsIn(prediction.description),
  ...imageryPair(prediction.imagery ?? { image: prediction.image_uri }),
  overlay: prediction.assets?.pmtiles
    ? { url: prediction.assets.pmtiles, layer: "predictions" }
    : undefined,
  // The presigned link changes with every refetch, which would load the features again.
  geojsonUrl:
    prediction.visibility === "public"
      ? predictionFileUrl(prediction.id, "result.geojson")
      : prediction.assets?.geojson,
  zoom: prediction.zoom,
  modelStacId: prediction.local_model_stac_id,
  modelTitle: getModelUsed(prediction),
});

export const listPath = (kind: CatalogKind): string =>
  kind === "training"
    ? APPLICATION_ROUTES.DATASETS
    : APPLICATION_ROUTES.PREDICTION_DATASETS;

export const entryPath = ({
  kind,
  id,
}: Pick<CatalogEntry, "kind" | "id">): string => `${listPath(kind)}/${id}`;

export const stacItemUrl = ({
  kind,
  stacId,
}: Pick<CatalogEntry, "kind" | "stacId">): string => {
  const collection = kind === "training" ? "datasets" : "predictions";
  return `${STAC_CATALOG_API_URL.replace(/\/+$/, "")}/collections/${collection}/items/${stacId}`;
};

export const kindNoun = (kind: CatalogKind, count: number): string =>
  `${kind === "training" ? "dataset" : "prediction"}${count === 1 ? "" : "s"}`;

export const countNoun = (kind: CatalogKind, count: number): string =>
  `${kind === "training" ? "label" : "feature"}${count === 1 ? "" : "s"}`;

export const formatDay = (date: string): string =>
  new Date(date).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });

export const hasOsmShapes = (
  result?: GeoJSON.FeatureCollection | null,
): boolean =>
  result?.features.some(({ properties }) => properties?.osm_id != null) ??
  false;

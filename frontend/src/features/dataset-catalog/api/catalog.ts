import { PMTiles } from "pmtiles";
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { API_ENDPOINTS, apiClient, stacClient } from "@/services";
import type {
  CatalogEntry,
  CatalogKind,
  CatalogPageResult,
  DatasetRow,
  MapPoints,
  PredictionRow,
  StacLink,
} from "@/features/dataset-catalog/types";
import {
  datasetEntry,
  HUGGING_FACE_DATASETS,
  predictionEntry,
} from "@/features/dataset-catalog/utils/entries";
import { showErrorToast } from "@/utils";

export const CATALOG_PAGE_SIZE = 8;

export type CatalogSort = "stars" | "newest" | "models";
export type CatalogOwner = "all" | "pinned" | "mine";
export type CatalogVisibility = "all" | "public" | "private";

export type OwnerFilter = {
  user?: number;
  visibility?: "public" | "private";
  listed?: false;
  is_pinned?: true;
};

export const ownerFilter = (
  owner: CatalogOwner,
  visibility: CatalogVisibility,
  userId: number | undefined,
): OwnerFilter => ({
  ...(owner === "mine" && userId !== undefined ? { user: userId } : {}),
  ...(owner === "pinned" ? { is_pinned: true } : {}),
  // `listed: false` lets admins see other people's private rows.
  ...(visibility === "private"
    ? { visibility: "private", listed: false }
    : visibility === "public"
      ? { visibility: "public" }
      : {}),
});

type CatalogQuery = {
  category: string | null;
  search: string;
  ownerFilter: OwnerFilter;
  sort: CatalogSort;
  offset: number;
};

const LIST_ENDPOINTS: Record<CatalogKind, string> = {
  training: API_ENDPOINTS.GET_TRAINING_DATASETS_V2,
  predictions: API_ENDPOINTS.GET_AI_PREDICTIONS,
};

const LIST_FILTERS = {
  training: { listed: true, status: "built", latest: true },
  predictions: { listed: true, status: "completed" },
} as const;

export const catalogOrdering = (
  kind: CatalogKind,
  sort: CatalogSort,
): string => {
  const newest = kind === "training" ? "-created_at" : "-submitted_at";
  const leading: Record<CatalogSort, string[]> = {
    newest: [],
    stars: ["-is_pinned", "-star_count"],
    models: ["-models_count"],
  };
  return [...leading[sort], newest].join(",");
};

const getCatalogPage = async (
  kind: CatalogKind,
  { category, search, ownerFilter, sort, offset }: CatalogQuery,
): Promise<CatalogPageResult> => {
  const params = {
    ...LIST_FILTERS[kind],
    ...ownerFilter,
    category: category ?? undefined,
    search: search || undefined,
    ordering: catalogOrdering(kind, sort),
    limit: CATALOG_PAGE_SIZE,
    offset,
  };
  if (kind === "predictions") {
    const { data } = await apiClient.get<{
      count: number;
      results: PredictionRow[];
    }>(LIST_ENDPOINTS[kind], { params });
    return { count: data.count, entries: data.results.map(predictionEntry) };
  }
  const { data } = await apiClient.get<{
    count: number;
    results: DatasetRow[];
  }>(LIST_ENDPOINTS[kind], { params: { ...params, expand: "stac" } });
  return { count: data.count, entries: data.results.map(datasetEntry) };
};

export const useCatalogPage = (kind: CatalogKind, query: CatalogQuery) =>
  useQuery({
    queryKey: ["catalog", kind, "list", query],
    queryFn: () => getCatalogPage(kind, query),
    placeholderData: (previous, previousQuery) =>
      previousQuery?.queryKey[1] === kind
        ? keepPreviousData(previous)
        : undefined,
  });

/** The hashtags of the entries a search finds, most used first. */
export const useHashtags = (
  kind: CatalogKind,
  search: string,
  category: string | null,
  ownerFilter: OwnerFilter,
  enabled: boolean,
) =>
  useQuery({
    queryKey: ["catalog", kind, "hashtags", search, category, ownerFilter],
    queryFn: async () => {
      const { data } = await apiClient.get<{ tag: string; count: number }[]>(
        `${LIST_ENDPOINTS[kind]}hashtags/`,
        {
          params: {
            ...LIST_FILTERS[kind],
            ...ownerFilter,
            category: category ?? undefined,
            search: search || undefined,
          },
        },
      );
      return data;
    },
    enabled,
  });

/** One point per listed row; also the source of the counts per feature. */
export const useMapPoints = (
  kind: CatalogKind,
  search = "",
  ownerFilter: OwnerFilter = {},
) =>
  useQuery({
    queryKey: ["catalog", kind, "points", search, ownerFilter],
    queryFn: async () => {
      const { data } = await apiClient.get<MapPoints>(
        `${LIST_ENDPOINTS[kind]}centroid/`,
        {
          params: {
            ...LIST_FILTERS[kind],
            ...ownerFilter,
            search: search || undefined,
          },
        },
      );
      return data;
    },
    placeholderData: (previous, previousQuery) =>
      previousQuery?.queryKey[1] === kind
        ? keepPreviousData(previous)
        : undefined,
  });

export const useDataset = (id: string | undefined) =>
  useQuery({
    queryKey: ["catalog", "training", "detail", id],
    queryFn: async () => {
      const { data } = await apiClient.get<DatasetRow>(
        `${LIST_ENDPOINTS.training}${id}/`,
        { params: { expand: "stac" } },
      );
      if (!data.stac) throw new Error(`Dataset ${id} has no STAC item`);
      return data;
    },
    enabled: id !== undefined,
  });

export const usePublishedPrediction = (id: string | undefined) =>
  useQuery({
    queryKey: ["catalog", "predictions", "detail", id],
    queryFn: async () => {
      const { data } = await apiClient.get<PredictionRow>(
        `${LIST_ENDPOINTS.predictions}${id}/`,
      );
      return data;
    },
    enabled: id !== undefined,
  });

type PublishedItem = {
  license?: string;
  description?: string;
  links: StacLink[];
};

/** What the owner set when publishing; only a published prediction has a STAC item. */
export const usePublishedItem = (stacId: string, isPublished: boolean) =>
  useQuery({
    queryKey: ["catalog", "predictions", "item", stacId],
    queryFn: async () => {
      const { data } = await stacClient.get<{
        properties: Omit<PublishedItem, "links">;
        links: StacLink[];
      }>(`/collections/predictions/items/${stacId}`);
      return { ...data.properties, links: data.links };
    },
    enabled: isPublished,
  });

type ValidationSummary = { tiles: number; checked: number; accepted: number };

/** The newest published validation of a source; null when it has none. */
export const useValidation = (kind: CatalogKind, sourceId: string) =>
  useQuery({
    queryKey: ["catalog", kind, "validation", sourceId],
    queryFn: async (): Promise<ValidationSummary | null> => {
      const { data } = await apiClient.get<{
        results: { slug: string; status: string }[];
      }>("validation/projects/", {
        params: {
          source_id: sourceId,
          type: kind === "training" ? "training" : "prediction",
        },
      });
      const project = data.results.find(({ status }) => status !== "draft");
      if (!project) return null;
      const summary = await apiClient.get<ValidationSummary>(
        `validation/projects/${project.slug}/summary/`,
      );
      return summary.data;
    },
  });

export const useFileSize = (url: string | undefined) =>
  useQuery({
    queryKey: ["catalog", "file-size", url],
    queryFn: async () => {
      const { headers } = await apiClient.head(url!);
      return Number(headers["content-length"]);
    },
    enabled: url !== undefined,
  });

/** Copies without lower zooms would leave the map empty until it is zoomed in. */
export const useSavedImagery = ({ savedImagery }: CatalogEntry) =>
  useQuery({
    queryKey: ["catalog", "saved-imagery", savedImagery],
    queryFn: async () => {
      const headers = await Promise.all(
        Object.values(savedImagery!)
          .filter((url) => url !== undefined)
          .map((url) => new PMTiles(url.replace("pmtiles://", "")).getHeader()),
      );
      return headers.every(({ minZoom, maxZoom }) => minZoom < maxZoom)
        ? savedImagery!
        : null;
    },
    enabled: Boolean(savedImagery),
    staleTime: Infinity,
  });

export type HuggingFaceRepo = { id: string; url: string; isPublic: boolean };

/** Hugging Face answers 401 for a private or missing repository. */
export const useHuggingFaceRepo = (
  url: string | undefined,
): HuggingFaceRepo | undefined => {
  const id = url?.slice(HUGGING_FACE_DATASETS.length);
  const { data: isPublic } = useQuery({
    queryKey: ["hugging-face-dataset", id],
    queryFn: async () => {
      const { ok, status } = await fetch(
        `https://huggingface.co/api/datasets/${id}`,
      );
      if (!ok && status !== 401)
        throw new Error(`Hugging Face answered ${status} for ${id}`);
      return ok;
    },
    enabled: id !== undefined,
    retry: false,
  });
  return url && id && isPublic !== undefined
    ? { id, url, isPublic }
    : undefined;
};

type TrainedModel = {
  id: number;
  name: string;
  stac_item_id: string;
  created_at: string;
  user: { username: string };
};

export const useModelsTrainedOn = (datasetId: number, enabled: boolean) =>
  useQuery({
    queryKey: ["catalog", "training", "models", datasetId],
    queryFn: async () => {
      const { data } = await apiClient.get<{ results: TrainedModel[] }>(
        "local-models/",
        { params: { runs__dataset: datasetId, published: "all", limit: 100 } },
      );
      return data.results;
    },
    enabled,
  });

const useCatalogMutation = <TVariables>(
  kind: CatalogKind,
  send: (variables: TVariables) => Promise<unknown>,
) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: send,
    onError: (error) => showErrorToast(error),
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: ["catalog", kind] }),
        ...(kind === "predictions"
          ? [["prediction"], ["offline-predictions"]].map((queryKey) =>
              queryClient.invalidateQueries({ queryKey }),
            )
          : []),
      ]),
  });
};

export const useToggleStar = ({ kind, stacId, isStarred }: CatalogEntry) =>
  useCatalogMutation<void>(kind, () =>
    apiClient.request({
      url: "stars/",
      method: isStarred ? "DELETE" : "POST",
      params: { target_id: stacId },
    }),
  );

export const usePin = (kind: CatalogKind, id: number) =>
  useCatalogMutation<boolean>(kind, (isPinned) =>
    apiClient.patch(`${LIST_ENDPOINTS[kind]}${id}/pin/`, {
      is_pinned: isPinned,
    }),
  );

type ImageryTerms = { imagery_license?: string };
type PublishTerms = ImageryTerms & { license: string; note: string };

/** Publishes under the given terms; null unpublishes. */
export const usePublishPrediction = (id: number) =>
  useCatalogMutation<PublishTerms | null>("predictions", (terms) =>
    apiClient.post(
      `${LIST_ENDPOINTS.predictions}${id}/${terms ? "publish" : "unpublish"}/`,
      terms ?? undefined,
    ),
  );

/** Publishes with the imagery license, when it is needed; null unpublishes. */
export const usePublishDataset = (id: number) =>
  useCatalogMutation<ImageryTerms | null>("training", (terms) =>
    apiClient.post(
      `${LIST_ENDPOINTS.training}${id}/${terms ? "publish" : "unpublish"}/`,
      terms ?? undefined,
    ),
  );

export const usePublishToHuggingFace = (id: number) =>
  useCatalogMutation<ImageryTerms>("training", (terms) =>
    apiClient.post(`${LIST_ENDPOINTS.training}${id}/publish-hf/`, terms),
  );

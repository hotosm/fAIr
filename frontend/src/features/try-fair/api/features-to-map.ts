import { API_ENDPOINTS, apiClient } from "@/services";
import { skipToken, useQuery } from "@tanstack/react-query";
import {
  APIBaseModelItem,
  APIBaseModelsResponse,
  FeaturesToMapResponse,
} from "@/features/try-fair/types/data-types";

// Expanded API STAC metadata can omit its top-level ID. Selection and URL
// state use that ID, so restore it from the registry's canonical pointer.
// Rows still registering or failed have stac: null and are dropped.
const normalizeModelIds = (
  data: APIBaseModelsResponse,
): APIBaseModelsResponse => ({
  ...data,
  results: data.results
    .filter((model) => model.stac)
    .map((model) => ({
      ...model,
      stac: { ...model.stac, id: model.stac_item_id },
    })),
});

// The API orders categories by slug; the catch-all Other goes last.
export const getFeaturesToMap = async (): Promise<FeaturesToMapResponse> => {
  const res = await apiClient.get<FeaturesToMapResponse>(
    API_ENDPOINTS.GET_CATEGORIES,
  );
  const isOther = (slug: string) => Number(slug === "other");
  return {
    ...res.data,
    results: [...res.data.results].sort(
      (a, b) => isOther(a.slug) - isOther(b.slug),
    ),
  };
};

export const useGetFeaturesToMap = () => {
  return useQuery({
    queryKey: ["features-to-map"],
    queryFn: getFeaturesToMap,
  });
};

export const getAPIBaseModels = async (
  category: string,
): Promise<APIBaseModelsResponse> => {
  const res = await apiClient.get<APIBaseModelsResponse>(
    API_ENDPOINTS.GET_API_BASE_MODELS(category),
  );
  return normalizeModelIds(res.data);
};

export const useGetAPIBaseModels = (category: string, enabled = true) => {
  return useQuery({
    queryKey: ["api-base-models", category],
    queryFn: () => getAPIBaseModels(category),
    enabled: enabled && Boolean(category),
  });
};

export const getAPILocalModels = async (
  category: string,
): Promise<APIBaseModelsResponse> => {
  const res = await apiClient.get<APIBaseModelsResponse>(
    API_ENDPOINTS.GET_API_LOCAL_MODELS(category),
  );
  return normalizeModelIds(res.data);
};

export const useGetAPILocalModels = (category: string, enabled = true) => {
  return useQuery({
    queryKey: ["api-local-models", category],
    queryFn: () => getAPILocalModels(category),
    enabled: enabled && Boolean(category),
  });
};

export const getAllAPIBaseModels = async (
  category: string,
): Promise<APIBaseModelsResponse> => {
  const res = await apiClient.get<APIBaseModelsResponse>(
    API_ENDPOINTS.GET_ALL_API_BASE_MODELS(category),
  );
  return normalizeModelIds(res.data);
};

export const useGetAllAPIBaseModels = (category: string, enabled = true) => {
  return useQuery({
    queryKey: ["all-api-base-models", category],
    queryFn: () => getAllAPIBaseModels(category),
    enabled: enabled && Boolean(category),
  });
};

export const getAllAPILocalModels = async (
  category: string,
): Promise<APIBaseModelsResponse> => {
  const res = await apiClient.get<APIBaseModelsResponse>(
    API_ENDPOINTS.GET_ALL_API_LOCAL_MODELS(category),
  );
  return normalizeModelIds(res.data);
};

export const useGetAllAPILocalModels = (category: string, enabled = true) => {
  return useQuery({
    queryKey: ["all-api-local-models", category],
    queryFn: () => getAllAPILocalModels(category),
    enabled: enabled && Boolean(category),
  });
};

export const usePinnedModelStats = () =>
  useQuery({
    queryKey: ["pinned-model-stats"],
    queryFn: async () => {
      const responses = await Promise.all(
        [
          API_ENDPOINTS.GET_PINNED_API_BASE_MODELS,
          API_ENDPOINTS.GET_PINNED_API_LOCAL_MODELS,
        ].map((endpoint) =>
          apiClient.get<{ results: Omit<APIBaseModelItem, "stac">[] }>(
            endpoint,
          ),
        ),
      );
      return new Map(
        responses
          .flatMap((response) => response.data.results)
          .map((model) => [model.stac_item_id, model]),
      );
    },
  });

const getAPIModelsAt = async (
  endpoint: string,
): Promise<APIBaseModelsResponse> => {
  const res = await apiClient.get<APIBaseModelsResponse>(endpoint);
  return normalizeModelIds(res.data);
};

export const useGetAPIBaseModelById = (id: string | null, enabled = true) => {
  return useQuery({
    queryKey: ["api-base-model-by-id", id],
    retry: 1,
    queryFn:
      enabled && id
        ? () => getAPIModelsAt(API_ENDPOINTS.GET_API_BASE_MODEL_BY_ID(id))
        : skipToken,
  });
};

export const useGetAPILocalModelById = (id: string | null, enabled = true) => {
  return useQuery({
    queryKey: ["api-local-model-by-id", id],
    retry: 1,
    queryFn:
      enabled && id
        ? () => getAPIModelsAt(API_ENDPOINTS.GET_API_LOCAL_MODEL_BY_ID(id))
        : skipToken,
  });
};

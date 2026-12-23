import {
  FAIR_PREDICTOR_API_ENDPOINT,
  OSM_DATABASE_STATUS_API_ENDPOINT,
} from "@/config";

/**
 * The backend API endpoints.
 */
export const API_ENDPOINTS = {
  // Auth

  LOGIN: "auth/login/",
  AUTH_CALLBACK: "auth/callback/",
  USER: "auth/me/",
  REQUEST_EMAIL_VERIFICATION: "auth/me/request-email-verification/",
  VERIFY_EMAIL: "auth/me/verify-email/",

  // OSM Database

  GET_OSM_DATABASE_LAST_UPDATED: OSM_DATABASE_STATUS_API_ENDPOINT,

  // Predictions

  GET_MODEL_PREDICTIONS: FAIR_PREDICTOR_API_ENDPOINT,

  CREATE_OFFLINE_PREDICTION: "predictions/",
  GET_OFFLINE_PREDICTIONS: "predictions/",
  GET_SINGLE_OFFLINE_PREDICTIONS: (id: string) => `predictions/${id}`,
  GET_OFFLINE_PREDICTION_RESULT: (id: number) => `predictions/${id}/result/`,

  UPDATE_OFFLINE_PREDICTION: (id: number) => `predictions/${id}/`,
  GET_AI_PREDICTIONS: "predictions/",
  GET_AI_PREDICTIONS_CENTROIDS: "predictions/centroid/",

  // Feedbacks

  CREATE_FEEDBACK: "feedback/",
  BULK_FEEDBACK: "feedback/bulk/",
  COUNT_PREDICTION_RUN: "prediction-runs/",
  GET_FEEDBACKS: "feedback/",
  UPDATE_FEEDBACK: (id: number) => `feedback/${id}/`,
  DELETE_FEEDBACK: (id: number) => `feedback/${id}/`,

  // KPIs

  GET_KPI_STATS: "kpi/stats/",

  // GeoJSON to OSM

  GEOJSON_TO_OSM: "geojson2osm/",

  // Banner

  GET_BANNER: "banners/",

  // Models

  GET_MODELS: "local-models/",
  CREATE_MODEL: "model/",
  UPDATE_MODEL: (modelId: string) => `model/${modelId}/`,
  GET_MODEL_DETAILS: (id: string) => `model/${id}`,
  GET_MODELS_CENTROIDS: "models/centroid",

  // Training Areas & Datasets

  GET_TRAINING_DETAILS: (id: number) => `training/${id}`,
  GET_TRAINING_DATASETS: (searchQuery: string, ordering: string) =>
    `dataset/?search=${searchQuery}&ordering=${ordering}`,
  GET_TRAINING_DATASETS_V2: "datasets/",
  GET_TRAINING_DATASET: (id: number) => `dataset/${id}`,
  GET_TRAINING_AREA_GPX: (aoiId: number) => `aoi/gpx/${aoiId}`,
  GET_TRAINING_AREA_LABELS_FROM_OSM: (aoiId: number) =>
    `label/osm/fetch/${aoiId}/`,
  GET_TRAINING_AREA_LABELS: (aoiId: number) => `label/?aoi=${aoiId}`,
  GET_TRAINING_DATASET_LABELS: (aoiDatasetId: number, bbox: string) =>
    `label/?aoi__dataset=${aoiDatasetId}&in__bbox=${bbox}/`,
  GET_TRAINING_AREAS: (datasetId: number, offset: number, limit: number) =>
    `aoi/?dataset=${datasetId}&offset=${offset}&limit=${limit}`,
  GET_TRAINING_AREA: (aoiId: number) => `aoi/${aoiId}/`,
  GET_TRAINING_STATUS: (taskId: string) => `task/status/${taskId}`,
  GET_TRAINING_HISTORY: "trainings/",
  GET_TRAINING_FEEDBACKS: (trainingId: number) =>
    `feedback/?training=${trainingId}`,
  CREATE_TRAINING_DATASET: "dataset/",
  CREATE_TRAINING_AREA: "aoi/",
  CREATE_TRAINING_REQUEST: "training/",
  UPDATE_TRAINING: (id: number) => `training/publish/${id}/`,
  TERMINATE_TRAINING: (id: number) => `training/terminate/${id}/`,
  DELETE_TRAINING_AREA: (id: number) => `aoi/${id}/`,
  UPLOAD_TRAINING_AREA_LABELS: (aioId: number) => `label/upload/${aioId}/`,
  UPDATE_TRAINING_DATASET: (id: number) => `dataset/${id}/`,
  GET_TRAINING_DATASETS_CENTROIDS: "datasets/centroid/",

  // Workspaces
  GET_PREDICTIONS_PMTILES_URL: (predictionID: number, folder?: string) =>
    folder
      ? `/workspace/download/${folder}/meta.pmtiles/?url_only=true`
      : `/workspace/download/prediction_${predictionID}/meta.pmtiles/?url_only=true`,

  DOWNLOAD_PREDICTION_LABELS_FILE: (predictionID: number, folder?: string) =>
    folder
      ? `workspace/download/${folder}/labels.geojson`
      : `workspace/download/prediction_${predictionID}/labels.geojson`,
  DOWNLOAD_PREDICTION_RESULTS_POINTS_LABELS_FILE_: (
    predictionID: number,
    folder?: string,
  ) =>
    folder
      ? `workspace/download/${folder}/labels_points.geojson`
      : `workspace/download/prediction_${predictionID}/labels_points.geojson`,
  GET_PMTILES_URL: (trainingAreaId: number) =>
    `/workspace/download/training_${trainingAreaId}/meta.pmtiles/?url_only=true`,

  GET_TRAINING_WORKSPACE: (trainingId: number, directory_name: string) =>
    `workspace/training_${trainingId}/${directory_name}`,
  DOWNLOAD_TRAINING_FILE: (trainingId: number, directory_name: string) =>
    `workspace/download/training_${trainingId}/${directory_name}/`,
  TERMINATE_OFFLINE_PREDICTION: (id: number) => `prediction/terminate/${id}/`,
  RETRY_OFFLINE_PREDICTION: (id: number) => `prediction/${id}/retry/`,
  PUBLISH_OFFLINE_PREDICTION: (id: number) => `prediction/${id}/`,
  // Notifications
  NOTIFICATIONS: "notifications/me",

  UPDATE_NOTIFICATION: (id: number) => `notifications/mark-as-read/${id}/`,

  UPDATE_NOTIFICATIONS: "notifications/mark-all-as-read/",

  CREATE_MAPSWIPE_PROJECT: "mapswipe-project/",

  GET_MAPSWIPE_PROJECT_STATUS: (projectId: string) =>
    `mapswipe-project/${projectId}/`,

  // STAC
  GET_BASE_MODELS: (limit: number): string =>
    `/collections/base-models/items/?limit=${limit}`,
  GET_LOCAL_MODELS: (limit: number): string =>
    `/collections/local-models/items/?limit=${limit}`,
  GET_BASE_MODEL_BY_ID: (id: string): string =>
    `/collections/base-models/items/${id}`,
  GET_MODEL_ITEM: (id: string): string =>
    `/search?ids=${encodeURIComponent(id)}&collections=base-models,local-models`,

  GET_CATEGORIES: "/categories/",
  GET_API_BASE_MODELS: (category: string) =>
    `/base-models/?category=${category}&ordering=-total_runs,-star_count,-created_at&expand=stac&is_pinned=true`,

  GET_API_LOCAL_MODELS: (category: string) =>
    `/local-models/?category=${category}&ordering=-total_runs,-star_count,-created_at&expand=stac&is_pinned=true`,
  GET_ALL_API_BASE_MODELS: (category: string) =>
    `/base-models/?category=${category}&ordering=-total_runs,-star_count,-created_at&expand=stac`,
  GET_ALL_API_LOCAL_MODELS: (category: string) =>
    `/local-models/?category=${category}&ordering=-total_runs,-star_count,-created_at&expand=stac`,
  GET_PINNED_API_BASE_MODELS: "/base-models/?is_pinned=true&limit=100",
  GET_PINNED_API_LOCAL_MODELS: "/local-models/?is_pinned=true&limit=100",
  GET_API_BASE_MODEL_BY_ID: (id: string) =>
    `/base-models/?stac_item_id=${encodeURIComponent(id)}&expand=stac`,
  GET_API_LOCAL_MODEL_BY_ID: (id: string) =>
    `/local-models/?stac_item_id=${encodeURIComponent(id)}&expand=stac`,
  // Map large area
  MAP_LARGE_AREA_REQUEST: "/predictions/submit/",
  UPLOAD_PREDICTION_INPUT: "/predictions/uploads/",

  SAVE_USER_STATE: "/user-state/",
  GET_SINGLE_USER_STATE: (pid: string) =>
    `/user-state/${encodeURIComponent(pid)}/`,
  GET_USER_STATE: "/user-state/",
  EDIT_USER_STATE: (pid: number) => `/user-state/${pid}/`,

  // Base
};

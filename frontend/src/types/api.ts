import {
  BASE_MODELS,
  MapSwipeProcessingStatus,
  ModelTrainingStatus,
  PmtilesConversionStatus,
  PredictionRequestStatus,
} from "@/enums";
import { BBOX } from "./common";
import { GeoJsonProperties, Geometry } from "geojson";
import { PredictedFeatureStatus } from "@/enums/start-mapping";

/**
 * This file contains the different types/schema for the API responses from the backend.
 */

// Auth and User API response types

export type TLogin = {
  login_url: string;
};

export type TAuthenticate = {
  access_token: string;
};

export type TUser = {
  date_joined: string;
  email: string;
  img_url: string;
  is_active: boolean;
  is_staff: boolean;
  is_superuser: boolean;
  osm_id: number;
  user_permission: [];
  username: string;
  models_count: number;
  approved_predictions_count: number;
  feedbacks_count: number;
  datasets_count: number;
  profile_completion_percentage: number;
  newsletter_subscription: boolean;
  account_deletion_requested: boolean;
  unread_notifications_count: number;
  email_verified: boolean;
};

type TOSMUser = {
  date_joined: string;
  img_url: string;
  osm_id: number;
  username: string;
};

// Models API response types
export type TModel = {
  id: string;
  name: string;
  created_at: string;
  last_modified: string;
  published_training: number;
  status: number;
  dataset: number;
  accuracy: number;
  user: TOSMUser;
  thumbnail_url: string;
  base_model: string;
  description: string;
};

export type PaginatedModels = {
  count: number;
  next: string | null;
  previous: string | null;
  results: TModel[];
  hasNext: boolean;
  hasPrev: boolean;
};

export type PaginatedTrainings = {
  count: number;
  next: string | null;
  previous: string | null;
  results: TTrainingDetails[];
  hasNext: boolean;
  hasPrev: boolean;
};

export type TNotification = {
  id: number;
  created_at: string;
  message: string;
  is_read: boolean;
  related_obj: {
    id: number;
    model: number | null;
    type: string;
  } | null;
};

export type PaginatedNotifications = {
  count: number;
  next: string | null;
  previous: string | null;
  results: TNotification[];
  hasNext: boolean;
  hasPrev: boolean;
};

export type TModelDetails = TModel & {
  description: string;
  dataset: TTrainingDataset;
};

export type TTrainingAreaFeature = {
  type: "Feature";
  id: number;
  geometry: Geometry;
  properties: {
    created_at: string;
    label_fetched: string;
    label_status: number;
    last_modified: string;
    dataset: number;
  };
};

export type TTrainingArea = {
  type: "FeatureCollection";
  features: TTrainingAreaFeature[];
};

export type PaginatedTrainingArea = {
  count: number;
  next: string | null;
  previous: string | null;
  results: TTrainingArea;
  hasNext: boolean;
  hasPrev: boolean;
};

export type TTrainingDataset = {
  id: number;
  created_at: string;
  last_modified: string;
  name: string;
  status: number;
  user: {
    username: string;
    osm_id: number;
  };
  source_imagery: string;
  models_count: number;
  offset: number[];
};

// Training API response types

export type TTrainingDetails = {
  id: number;
  multimasks: false;
  input_contact_spacing: number;
  input_boundary_width: number;
  source_imagery: null;
  description: string;
  created_at: string;
  status: string;
  task_id: null;
  zoom_level: [number, number, number];
  started_at: string;
  finished_at: string;
  accuracy: number;
  epochs: number;
  chips_length: number;
  batch_size: number;
  freeze_layers: boolean;
  model: {
    base_model: BASE_MODELS;
    dataset: number;
    id: number;
    name: string;
    status: number;
  };
  created_by: number;
  user: TUser;
};

export type TTrainingStatus = {
  id: string;
  result: any;
  status: "PENDING";
  traceback: string;
};
// Training workspace API response types

export type TrainingWorkspace = {
  dir: Record<string, Record<string, number>>;
  file: Record<string, Record<string, number>>;
};
export type TTrainingFeedbacks = {
  count: number;
  next: string | null;
  previous: string | null;
  results: FeatureCollection;
};

// Centroid API response types

export type Feature = {
  type: "Feature";
  geometry: Geometry;
  id?: string | number;
  properties:
    | {
        mid: string;
      }
    | GeoJsonProperties;
};

export type FeatureCollection = {
  type: "FeatureCollection";
  features: [] | Feature[];
};

export type TPredictionsConfig = {
  area_threshold: number;
  checkpoint: string;
  confidence: number;
  ortho_max_angle_change_deg: number;
  model_id: string;
  ortho_skew_tolerance_deg: number;
  source: string;
  tolerance: number;
  orthogonalize: boolean;
  zoom_level: number;
  source_imagery?: string;
  folder?: string;
  model_name?: string;
};

export type TModelPredictionsConfig = TPredictionsConfig & {
  bbox: BBOX;
};

export type TOfflinePredictionsConfig = {
  description: string;
  config: TPredictionsConfig;
  geom: Geometry;
};

export type TModelPredictionFeature = {
  type: "Feature";
  geometry: Geometry;
  properties: {
    id?: number | string;
    _id?: number | string;
    config: TModelPredictionsConfig;
    status: PredictedFeatureStatus;
  };
  id?: string | number;
};

export type TOfflinePredictionold = {
  id: number;
  geom: Geometry;
  description: string | null;
  created_at: string;
  started_at: string | null;
  finished_at: string | null;
  published_at: string | null;
  status: ModelTrainingStatus;
  task_id: string;
  mapswipe_id: string | null;
  user: {
    username: string;
    osm_id: string;
  };
  model_name: string;
  config: TModelPredictionsConfig;
  result_count: number;
  published: boolean;
  result: null | {
    count: number;
    output?: {
      aois: string;
      pmtiles: string;
      predictions: string;
      predictions_points: string;
    };
  };
};

export type TMapSwipeProjectAPIResponse = {
  code: string;
  message: string;
  data: {
    project_id: string;
    status: string;
  };
};

type TFileResult = {
  name: string;
  url: string;
};
export type TMapSwipeProjectStatus = {
  id: string;
  firebaseId: string;
  name: string;
  status: string;
  projectType: string;
  description: string;
  topic: string;
  region: string;
  projectInstruction: string;
  lookFor: string;
  projectNumber: number;
  processingStatus: MapSwipeProcessingStatus;
  progress: number;
  groupSize: number;
  verificationNumber: number;
  requiredResults: number;
  numberOfContributorUsers: number;
  createdAt: string;
  lastContributionDate: string | null;
  requestingOrganization: {
    id: string;
    name: string;
  };
  webUrl: string;
  results: null | {
    mapswipe: {
      id: string;
      task_id: string;
      exportResults: {
        file: TFileResult;
      };
      pmtiles_conversion_status: PmtilesConversionStatus;
      exportAggregatedResultsWithGeometry: {
        file: TFileResult;
      };
      post_processed: null | {
        geom: string;
        pmtiles: string;
      };
    };
  };
};

export type TBaseModel = {
  id: number;
  name: string;
  description: string;
  accuracy: number;
  author: string;
  lastModified: string;
  task: string;
  version: string;
};

export type TBaseModelVariant = {
  name: string;
  classes: string;
  notes: string;
};

/** Params attached to a large-area prediction request. */
export type TPredictionRequestParams = {
  confidence_threshold: number;
  simplify_m?: number;
  min_area_m2?: number;
  h_maxima_depth?: number;
  sliding_stride?: number;
  seed_min_distance?: number;
  large_blob_area_px?: number;
  regularize_area_threshold?: number;
  regularize_overlap_tol_m2?: number;
  // Pipeline inputs such as `buildings_geojson_uri` are links.
  [key: string]: number | string | undefined;
};

/** Downloadable output assets attached to a completed prediction request. */
export type TPredictionRequestAssets = {
  geojson: string;
  geoparquet: string;
  /** Absent when the result has no features. */
  pmtiles?: string;
} | null;

/**
 * A single prediction request returned by the Map Large Area API.
 * Covers both in-progress requests (assets: null) and completed ones.
 */
export type TNewOfflinePrediction = {
  id: number;
  zenml_run_id: string | null;
  local_model_stac_id: string;
  image_uri: string;
  /** GeoJSON polygon describing the area of interest. null when bbox was used. */
  geometry: Geometry | null;
  /** Bounding box used when the whole imagery extent was selected. */
  bbox?: [number, number, number, number] | null;
  zoom: number;
  params: TPredictionRequestParams;
  remove_osm: boolean;
  visibility: "private" | "public";
  description: string;
  status: PredictionRequestStatus;
  results_ready: boolean;
  /** Features in the result; null until it is counted. */
  feature_count: number | null;
  assets: TPredictionRequestAssets;
  mapswipe_project_id: string;
  user: {
    osm_id: number;
    username: string;
  };
  submitted_at: string;
  last_polled_at: string | null;

  // Legacy offline-prediction fields — not present on the current prediction
  // request response, kept optional for older consumers.
  geom?: Geometry;
  created_at?: string;
  started_at?: string | null;
  finished_at?: string | null;
  published_at?: string | null;
  task_id?: string;
  mapswipe_id?: string | null;
  model_name?: string;
  config?: TModelPredictionsConfig;
  result_count?: number;
  published?: boolean;
};

export type TOfflinePrediction = {
  id: number;
  zenml_run_id: string | null;
  /** Why the request failed; null unless status is failed. */
  error?: string | null;
  local_model_stac_id: string;
  /** Title from the model's STAC item; null when STAC is unavailable. */
  model_title?: string | null;
  image_uri: string;
  /** Tile URL of each model input, by input name. */
  imagery?: Record<string, string>;
  category?: string;
  /** GeoJSON polygon describing the area of interest. null when bbox was used. */
  geometry: Geometry | null;
  /** Bounding box used when the whole imagery extent was selected. */
  bbox?: [number, number, number, number] | null;
  zoom: number;
  params: TPredictionRequestParams;
  remove_osm: boolean;
  visibility: "private" | "public";
  description: string;
  status: PredictionRequestStatus;
  /** Where an unfinished request is; null once it is finished. */
  stage?:
    | "queued"
    | "downloading_imagery"
    | "predicting"
    | "writing_results"
    | null;
  results_ready: boolean;
  /** Features in the result; null until it is counted. */
  feature_count: number | null;
  assets: TPredictionRequestAssets;
  mapswipe_project_id: string;
  user: {
    osm_id: number;
    username: string;
  };
  submitted_at: string;
  last_polled_at: string | null;
  // Old Offline

  geom: Geometry;
  created_at: string;
  started_at: string | null;
  finished_at: string | null;
  published_at: string | null;
  task_id: string;
  mapswipe_id: string | null;

  model_name: string;
  config: TModelPredictionsConfig;
  result_count: number;
  published: boolean;
};

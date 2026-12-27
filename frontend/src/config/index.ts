import { BASE_MODELS } from "@/enums";
import { ENVS } from "@/config/env";
import { StyleSpecification } from "maplibre-gl";
import { PredictedFeatureStatus } from "@/enums/start-mapping";

// ==============================================================================================================================
// Helper functions
// ==============================================================================================================================

/**
 * Helper function to safely parse environment variables as integers.
 */
export const parseIntEnv = (
  value: string | undefined,
  defaultValue: number,
): number =>
  value !== undefined && !isNaN(parseInt(value, 10))
    ? parseInt(value, 10)
    : defaultValue;

/**
 * Helper function to safely parse environment variables as floats.
 */
export const parseFloatEnv = (
  value: string | undefined,
  defaultValue: number,
): number =>
  value !== undefined && !isNaN(parseFloat(value))
    ? parseFloat(value)
    : defaultValue;

/**
 * Helper function to safely parse environment variables as strings.
 */
export const parseStringEnv = (
  value: string | undefined,
  defaultValue: string,
): string => (value && value.trim() !== "" ? value.trim() : defaultValue);

// Authentication
export const AUTH_PROVIDER: string = parseStringEnv(
  ENVS.AUTH_PROVIDER,
  "legacy",
);
export const HANKO_URL: string = parseStringEnv(
  ENVS.HANKO_URL,
  "https://dev.login.hotosm.org",
);
export const FAIR_DEV_TOKEN: string | undefined = ENVS.FAIR_DEV_TOKEN;
export const FRONTEND_URL: string =
  typeof window !== "undefined"
    ? window.location.origin
    : "http://localhost:5173";

export const NODE_ENV: string = parseStringEnv(ENVS.NODE_ENV, "development");
export const IS_DEV = NODE_ENV === "development";
export const IS_PROD = NODE_ENV === "production";

// ==============================================================================================================================
// API Endpoints
// ==============================================================================================================================

/**
 * The backend api endpoint url.
 * Note: Ensure CORs is enabled in the backend and access is given to your port.
 */
export const BASE_API_URL: string = parseStringEnv(
  ENVS.BASE_API_URL,
  "http://localhost:8000/api/v1/",
);

/**
 * The STAC Catalog API endpoint url. This is used to fetch the base models, datasets and local models as STAC items from the catalog.
 */
export const STAC_CATALOG_API_URL: string = parseStringEnv(
  ENVS.FAIR_STAC_CATALOG_BASE_URL,
  "https://stac.dev.ai.hotosm.org/",
);

/**
 * The Base URL for OAM's Titiler.
 */
export const OAM_TITILER_ENDPOINT: string = parseStringEnv(
  ENVS.OAM_TITILER_ENDPOINT,
  "https://titiler.hotosm.org/",
);

/**
 * The new S3 bucket for OAM aerial imageries.
 */
export const OAM_S3_BUCKET_URL: string = parseStringEnv(
  ENVS.OAM_S3_BUCKET_URL,
  "https://oin-hotosm-prod.s3.us-east-1.amazonaws.com/",
);

/**
 * The remote url to JOSM.
 */
export const JOSM_REMOTE_URL: string = parseStringEnv(
  ENVS.JOSM_REMOTE_URL,
  "http://127.0.0.1:8111/",
);

/**
 * The OSM Database status API endpoint.
 */
export const OSM_DATABASE_STATUS_API_ENDPOINT: string = parseStringEnv(
  ENVS.OSM_DATABASE_STATUS_API_URL,
  "https://api-prod.raw-data.hotosm.org/v1/status/",
);

/**
 * The model prediction endpoint.
 */
export const FAIR_PREDICTOR_API_ENDPOINT: string = parseStringEnv(
  ENVS.FAIR_PREDICTOR_API_URL,
  "https://predictor-dev.fair.hotosm.org/predict/",
);

/**
 * Fair YouTube Updates URL.
 */
export const FAIR_YOUTUBE_UPDATES_URL: string = parseStringEnv(
  ENVS.FAIR_YOUTUBE_UPDATES_URL,
  "https://raw.githubusercontent.com/hotosm/fAIr/develop/docs/assets/fair-updates.json",
);

/**
 * FAIR Youtube Backup Video URL.
 */
export const BACKUP_VIDEO_URL: string = parseStringEnv(
  ENVS.FAIR_VIDEO_BACKUP_URL,
  "https://www.youtube.com/embed/N2_9Bvm05_0?si=to_2aoeRCW3APmmZ",
);
// ==============================================================================================================================
// Local & Session Storage Keys
// ==============================================================================================================================

/**
 * The key used to store the access token in local storage for the application.
 */
export const HOT_FAIR_LOCAL_STORAGE_ACCESS_TOKEN_KEY: string =
  "___hot_fAIr_access_token";

/**
 * The key used to store the redirect URL after login in session storage for the application.
 */
export const HOT_FAIR_SESSION_REDIRECT_KEY: string =
  "___hot_fAIr_redirect_after_login";

/**
 * The key used to indicate a successful login session for the application.
 */
export const HOT_FAIR_LOGIN_SUCCESSFUL_SESSION_KEY: string =
  "__hot_fair_login_successful";

/**
 * The key used to send a first-time Hanko user to onboarding at most once per tab.
 */
export const HOT_FAIR_ONBOARDING_REDIRECT_SESSION_KEY: string =
  "__hot_fair_onboarding_redirect";

/**
 * The key used to store the model form data in session storage to preserve the state incase the user
 * visits ID Editor or JOSM to map a training area.
 * Local storage is used to withstand reloads and network issues.
 */
export const HOT_FAIR_MODEL_CREATION_LOCAL_STORAGE_KEY: string =
  "__hot_fair_model_creation_formdata";

/**
 * The key used to store the banner state in local storage for the application.
 */
export const HOT_FAIR_BANNER_LOCAL_STORAGE_KEY: string =
  "__hot_fair_banner_closed";

/**
 * The key used to store the predictions for the specific model in the users local storage.
 */
export const HOT_FAIR_MODEL_PREDICTIONS_LOCAL_STORAGE_KEY = (
  modelId: string,
): string => `__hot_fair_model_predictions_for_model_${modelId}`;

/**
 * The key used to store the model input choices the user last applied for a model.
 */
export const TRY_FAIR_MODEL_INPUTS_LOCAL_STORAGE_KEY = (
  modelId: string,
): string => `__fAIr_try_fair_model_inputs_for_model_${modelId}`;

/**
 * The key used to store the training area tour seen status in local storage for the application.
 */
export const TRAINING_AREA_TOUR_LOCAL_STORAGE_KEY =
  "__fAIr_training_area_tour_seen";

/**
 * The key used to store whether the Start Mapping tour offer was answered.
 */
export const TRY_FAIR_TOUR_LOCAL_STORAGE_KEY = "__fAIr_try_fair_tour";

/** The key used to store whether hovering a prediction shows its details. */
export const TRY_FAIR_HOVER_DETAILS_LOCAL_STORAGE_KEY =
  "__fAIr_try_fair_hover_details";

// ==============================================================================================================================
// Training Area Configurations
// ==============================================================================================================================

/**
 * The maximum allowed area size (in square meters) for training areas.
 */
export const MAX_TRAINING_AREA_SIZE: number = parseIntEnv(
  ENVS.MAX_TRAINING_AREA_SIZE,
  5000000,
);

/**
 * The minimum allowed area size (in square meters) for training areas.
 * The default is set to 5797 sq. meters (1.43 acres).
 */
export const MIN_TRAINING_AREA_SIZE: number = parseIntEnv(
  ENVS.MIN_TRAINING_AREA_SIZE,
  5797,
);

/**
 * The maximum allowed area (in square kilometers) for a "Map Large Area"
 * request. There is no minimum limit. Controlled by
 * VITE_MAP_LARGE_AREA_MAX_SIZE_SQKM; defaults to 5000 km².
 */
export const MAP_LARGE_AREA_MAX_SIZE_SQKM: number = parseIntEnv(
  ENVS.MAP_LARGE_AREA_MAX_SIZE_SQKM,
  5000,
);

/** The same Map Large Area limit expressed in square meters (turf area unit). */
export const MAP_LARGE_AREA_MAX_SIZE_SQM: number =
  MAP_LARGE_AREA_MAX_SIZE_SQKM * 1_000_000;

/**
 * The maximum file size (in bytes) allowed for training area upload.
 * The default is set to 1 MB.
 */
export const MAX_TRAINING_AREA_UPLOAD_FILE_SIZE: number = parseIntEnv(
  ENVS.MAX_TRAINING_AREA_UPLOAD_FILE_SIZE,
  1 * 1024 * 1024,
);

/**
 * The maximum GeoJSON file(s) containing the training labels, a user can upload for an AOI/Training Area.
 * Default value: 1 (1 GeoJSON file).
 */
export const MAX_GEOJSON_FILE_UPLOAD_FOR_TRAINING_AREA_LABELS: number =
  parseIntEnv(ENVS.MAX_GEOJSON_FILE_UPLOAD_FOR_TRAINING_AREA_LABELS, 1);

/**
 * The maximum GeoJSON file(s) containing the training areas/AOI polygon geometry that a user can upload.
 * Default value: 10 (10 GeoJSON files, assumming each file has a single AOI).
 */
export const MAX_GEOJSON_FILE_UPLOAD_FOR_TRAINING_AREAS: number = parseIntEnv(
  ENVS.MAX_GEOJSON_FILE_UPLOAD_FOR_TRAINING_AREAS,
  10,
);

/**
 * The maximum polygon geometry a single training area GeoJSON file can contain.
 * Default value: 10 (10 polygon geometries).
 */
export const MAX_ACCEPTABLE_POLYGON_IN_TRAINING_AREA_GEOJSON_FILE: number =
  parseIntEnv(ENVS.MAX_ACCEPTABLE_POLYGON_IN_TRAINING_AREA_GEOJSON_FILE, 10);

// ==============================================================================================================================
// Map Configurations
// ==============================================================================================================================

/**
 * The maximum zoom level for the map.
 * Model predictions require a max zoom of 22.
 */
export const MAX_ZOOM_LEVEL: number = parseIntEnv(ENVS.MAX_ZOOM_LEVEL, 22);

/**
 * The minimum zoom level for the map before the prediction components can be activated.
 */
export const MIN_ZOOM_LEVEL_FOR_START_MAPPING_PREDICTION: number = parseIntEnv(
  ENVS.MIN_ZOOM_LEVEL_FOR_START_MAPPING_PREDICTION,
  18,
);

/**
 * The instruction to show the users when they haven't reach the minimum zoom level on the start mapping page.
 */
export const MINIMUM_ZOOM_LEVEL_INSTRUCTION_FOR_PREDICTION: string = `Zoom in to at least zoom ${MIN_ZOOM_LEVEL_FOR_START_MAPPING_PREDICTION} to start mapping.`;

/**
 * A unique ID to append to all custom map sources and layers ids. This is useful for the legend component to dynamically get the layers on the map excluding the basemaps styles.
 */
export const MAP_STYLES_PREFIX: string = "fAIr";

/**
 * The minimum zoom level to show the training area labels.
 */
export const MIN_ZOOM_LEVEL_FOR_TRAINING_AREA_LABELS: number = parseIntEnv(
  ENVS.MIN_ZOOM_LEVEL_FOR_TRAINING_AREA_LABELS,
  18,
);

/**
 * OSM Basemap style.
 */
export const MAP_STYLES: Record<string, string | StyleSpecification> = {
  OSM: {
    version: 8,
    // "glyphs": "mapbox://fonts/mapbox/{fontstack}/{range}.pbf",
    //https://fonts.openmaptiles.org/{fontstack}/{range}.pbf
    glyphs: "https://demotiles.maplibre.org/font/{fontstack}/{range}.pbf",
    sources: {
      "raster-tiles": {
        type: "raster",
        tiles: ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"],
        tileSize: 256,
        attribution:
          '© <a href="https://www.openstreetmap.org/copyright/">OpenStreetMap</a> contributors',
      },
    },
    layers: [
      // A neutral background under the raster tiles so the canvas isn't white
      // before OSM tiles load (and during imagery layer swaps) — removes the
      // white flash on refresh.
      {
        id: "background",
        type: "background",
        paint: { "background-color": "#e8e8e8" },
      },
      {
        id: "simple-tiles",
        type: "raster",
        source: "raster-tiles",
        minzoom: 0,
        maxzoom: 19,
      },
    ],
  },
};

// ==============================================================================================================================
// Layers, Sources and Name Mappings
// ==============================================================================================================================

// Shared (Basemaps, Tile Boundaries)
export const TILE_BOUNDARY_LAYER_ID: string = `${MAP_STYLES_PREFIX}-tile-boundary-layer`;
export const TILE_BOUNDARY_SOURCE_ID: string = `${MAP_STYLES_PREFIX}-tile-boundaries`;
export const TMS_LAYER_ID: string = `${MAP_STYLES_PREFIX}-tileservice-layer`;
export const TMS_SOURCE_ID: string = `${MAP_STYLES_PREFIX}-tileservice-source`;
export const OSM_BASEMAP_LAYER_ID: string = `${MAP_STYLES_PREFIX}-osm-layer`;

// Start Mapping
export const ALL_MODEL_PREDICTIONS_SOURCE_ID: string = "all-predictions-source";
export const ALL_MODEL_PREDICTIONS_FILL_LAYER_ID: string = `${MAP_STYLES_PREFIX}-all-predictions-fill-layer`;
export const ALL_MODEL_PREDICTIONS_OUTLINE_LAYER_ID: string =
  "all-predictions-outline-layer";

// Layer status and corresponding colors
export const PREDICTED_LAYER_STATUS_COLORS: Record<string, string> = {
  [PredictedFeatureStatus.ACCEPTED]: "#23C16B",
  [PredictedFeatureStatus.REJECTED]: "#D63F40",
  [PredictedFeatureStatus.UNTOUCHED]: "#A243DC",
};
export const PREDICTION_IMAGERY_SOURCE: string = `${MAP_STYLES_PREFIX}-prediction-imagery-source`;
export const PREDICTION_IMAGERY_LAYER_ID: string = `${MAP_STYLES_PREFIX}-prediction-imagery-layer`;
// Training Areas
export const TRAINING_AREAS_AOI_FILL_COLOR: string = parseStringEnv(
  ENVS.TRAINING_AREAS_AOI_FILL_COLOR,
  "#247DCACC",
);
export const TRAINING_AREAS_AOI_OUTLINE_COLOR: string = parseStringEnv(
  ENVS.TRAINING_AREAS_AOI_OUTLINE_COLOR,
  "#247DCACC",
);
export const TRAINING_AREAS_AOI_OUTLINE_WIDTH: number = parseIntEnv(
  ENVS.TRAINING_AREAS_AOI_OUTLINE_WIDTH,
  4,
);
export const TRAINING_AREAS_AOI_FILL_OPACITY: number = parseFloatEnv(
  ENVS.TRAINING_AREAS_AOI_FILL_OPACITY,
  0.4,
);
export const TRAINING_AREAS_AOI_LABELS_FILL_OPACITY: number = parseFloatEnv(
  ENVS.TRAINING_AREAS_AOI_LABELS_FILL_OPACITY,
  0.3,
);
export const TRAINING_AREAS_AOI_LABELS_OUTLINE_WIDTH: number = parseIntEnv(
  ENVS.TRAINING_AREAS_AOI_LABELS_OUTLINE_WIDTH,
  2,
);
export const TRAINING_AREAS_AOI_LABELS_FILL_COLOR: string = parseStringEnv(
  ENVS.TRAINING_AREAS_AOI_LABELS_FILL_COLOR,
  "#D73434",
);
export const TRAINING_AREAS_AOI_LABELS_OUTLINE_COLOR: string = parseStringEnv(
  ENVS.TRAINING_AREAS_AOI_LABELS_OUTLINE_COLOR,
  "#D73434",
);

export const TRAINING_AREAS_MASK_FILL_COLOR: string = parseStringEnv(
  ENVS.TRAINING_AREAS_MASK_FILL_COLOR,
  "#D73434",
);

export const PREDICTIONS_RESULTS_POINT_FILL_COLOR: string = parseStringEnv(
  ENVS.PREDICTIONS_RESULTS_POINT_FILL_COLOR,
  "#34D77C",
);
export const PREDICTIONS_RESULTS_POINT_OUTLINE_COLOR: string = parseStringEnv(
  ENVS.PREDICTIONS_RESULTS_POINT_OUTLINE_COLOR,
  "#34D77C",
);

// Start Mapping Legend - only the fill layers are in the legend.
export const LEGEND_NAME_MAPPING: Record<string, string> = {
  [ALL_MODEL_PREDICTIONS_FILL_LAYER_ID]: "Default",
  // [REJECTED_MODEL_PREDICTIONS_FILL_LAYER_ID]: "Rejected",
  // [ACCEPTED_MODEL_PREDICTIONS_FILL_LAYER_ID]: "Accepted",
};

// Model Feedbacks
export const MODEL_FEEDBACKS_OUTLINE_LAYER_ID: string = `${MAP_STYLES_PREFIX}-feedbacks-outline-layer`;
export const MODEL_FEEDBACKS_SOURCE_ID: string = `${MAP_STYLES_PREFIX}-feedbacks-source`;
export const MODEL_FEEDBACKS_FILL_LAYER_ID: string = `${MAP_STYLES_PREFIX}-feedbacks-fill-layer`;
export const MODEL_FEEDBACKS_SYMBOL_LAYER_ID: string = `${MAP_STYLES_PREFIX}-feedbacks-symbol-layer`;
export const MODEL_FEEDBACKS_OUTLINE_WIDTH: number = 4;
export const MODEL_FEEDBACKS_FILL_OPACITY: number = 0.4;

// ==============================================================================================================================
// Others
// ==============================================================================================================================

/**
 * The matomo application ID.
 * Default value: "0".
 * Matomo will be used as an attribute in the hot-tracking component, so we need to pass it as string to the component.
 */
export const MATOMO_ID: string = parseStringEnv(ENVS.MATOMO_ID, "0");

/**
 * The matomo application domain.
 */
export const MATOMO_APP_DOMAIN: string = parseStringEnv(
  ENVS.MATOMO_APP_DOMAIN,
  "fair.hotosm.org",
);

/**
 * The matomo tracking URL.
 */
export const MATOMO_TRACKING_URL: string = parseStringEnv(
  ENVS.MATOMO_TRACKING_URL,
  "https://matomo.hotosm.org",
);

/**
 * The web component tag name used in `hotosm/ui` for the tracking component.
 */
export const HOT_TRACKING_HTML_TAG_NAME: string = "hot-tracking";

export const BANNER_TIMEOUT_DURATION: number = parseIntEnv(
  ENVS.BANNER_TIMEOUT_DURATION,
  3000,
);

/**
 * The file extensions for the prediction api.
 */
export const PREDICTION_API_FILE_EXTENSIONS: Record<BASE_MODELS, string> = {
  [BASE_MODELS.RAMP]: ".tflite",
  [BASE_MODELS.YOLOV8_V1]: ".onnx",
  [BASE_MODELS.YOLOV8_V2]: ".onnx",
};

/**
 * The time to poll the backend for the status of the AOI training labels fetching, in milliseconds (ms).
 * Default value: 5000 ms (5 seconds).
 */
export const TRAINING_AREA_LABELS_FETCH_POOLING_TIME_MS: number = parseIntEnv(
  ENVS.TRAINING_AREA_LABELS_FETCH_POOLING_INTERVAL_MS,
  5000,
);

/**
 * The time to poll the backend for the status of the OSM last updated time, in milliseconds (ms).
 * Default value: 10000 (ms i.e 10 seconds).
 */
export const OSM_LAST_UPDATED_POOLING_INTERVAL_MS: number = parseIntEnv(
  ENVS.OSM_LAST_UPDATED_POOLING_INTERVAL_MS,
  10000,
);

/**
 * The time to poll the backend for the user notifications, in milliseconds (ms).
 * Default value: 10000 (ms i.e 10 seconds).
 */
export const NOTIFICATIONS_POLLING_INTERVAL_MS: number = 10000;

/**
 * The current version of the application.
 * This is used in the OSM redirect callback when a training area is opened in OSM.
 */
export const FAIR_VERSION: string = parseStringEnv(ENVS.FAIR_VERSION, "v0.1");

/**
 * Comma separated hashtags to add to the OSM ID Editor redirection.
 * This is used in the OSM redirect callback when a training area is opened in OSM.
 */
export const OSM_HASHTAGS: string = parseStringEnv(
  ENVS.OSM_HASHTAGS,
  "#HOT-fAIr",
);

/**
 * Configuration for KPI Statistics Refetching Interval.
 */

// Default cache time in seconds (15 minutes)
const DEFAULT_KPI_STATS_CACHE_TIME_SECONDS: number = 900;

// Buffer time in milliseconds (1 second)
const REFRESH_BUFFER_MS: number = 1000;

/**
 * The cache time to poll the backend for updated KPI statistics, in milliseconds.
 * It includes an additional buffer to ensure fresh data retrieval.
 */
export const KPI_STATS_CACHE_TIME_MS: number =
  parseIntEnv(ENVS.KPI_STATS_CACHE_TIME, DEFAULT_KPI_STATS_CACHE_TIME_SECONDS) *
    1000 +
  REFRESH_BUFFER_MS;

/**
 * The maximum tolerance for a prediction to be considered valid in the start mapping page.
 */
export const MAXIMUM_PREDICTION_TOLERANCE: number = parseIntEnv(
  ENVS.MAXIMUM_PREDICTION_TOLERANCE,
  10,
);

/**
 * The maximum area for a prediction to be considered valid in the start mapping page.
 */
export const MAXIMUM_PREDICTION_AREA: number = parseIntEnv(
  ENVS.MAXIMUM_PREDICTION_AREA,
  20,
);

/**
 * The maximum value for the ortho_skew_tolerance_deg and ortho_max_angle_change_deg prediction settings.
 */
export const MAXIMUM_ORTHO_SKEW_TOLEARANCE_AND_MAX_ANGLE_CHANGE_IN_DEGREES: number =
  parseIntEnv(
    ENVS.MAXIMUM_ORTHO_SKEW_TOLEARANCE_AND_MAX_ANGLE_CHANGE_IN_DEGREES,
    45,
  );

/**
 * The base path to the model checkpoint files.
 */
export const FAIR_MODELS_BASE_PATH: string = parseStringEnv(
  ENVS.FAIR_MODELS_BASE_PATH,
  "/mnt/efsmount/data",
);

export const FAIR_BASE_MODELS_PATH: Record<BASE_MODELS, string> = {
  [BASE_MODELS.RAMP]: `${FAIR_MODELS_BASE_PATH}/basemodels/ramp/baseline.tflite`,
  [BASE_MODELS.YOLOV8_V1]: `${FAIR_MODELS_BASE_PATH}/basemodels/yolo/yolov8s_v1-seg.onnx`,
  [BASE_MODELS.YOLOV8_V2]: `${FAIR_MODELS_BASE_PATH}/basemodels/yolo/yolov8s_v2-seg.onnx`,
};

export const OPENAERIALMAP_MOSAIC_TILES_URL =
  "https://apps.kontur.io/raster-tiler/oam/mosaic/{z}/{x}/{y}.png";

/**
 *  The default offset step for the training labels offset controller.
 */
export const OFFSET_STEP: number = parseIntEnv(ENVS.OFFSET_STEP, 0.5);
// ==============================================================================================================================
// UI Settings
// ==============================================================================================================================

/**
 * Distance of the elements from the navbar in px for dropdowns and popups on the start mapping page.
 */
export const ELEMENT_DISTANCE_FROM_NAVBAR: number = 10;

// ==============================================================================================================================
// MapSwipe
// ==============================================================================================================================
export const MAPSWIPE_VERIFICATION_NUMBER: number = parseIntEnv(
  ENVS.MAPSWIPE_VERIFICATION_NUMBER,
  4,
);

export const MAPSWIPE_GROUP_SIZE: number = parseIntEnv(
  ENVS.MAPSWIPE_GROUP_SIZE,
  25,
);

/**
 * Mapswipe agreement colors for fill and outline.
 * Green for agreement is 1, Red for agreement is 0, and Purple for 0 < agreement < 1.
 */
export const MAPSWIPE_AGREEMENT_FILL_COLORS = {
  green: PREDICTED_LAYER_STATUS_COLORS[PredictedFeatureStatus.ACCEPTED],
  red: PREDICTED_LAYER_STATUS_COLORS[PredictedFeatureStatus.REJECTED],
  purple: PREDICTED_LAYER_STATUS_COLORS[PredictedFeatureStatus.UNTOUCHED],
};
export const MAPSWIPE_AGREEMENT_OUTLINE_COLORS = {
  green: PREDICTED_LAYER_STATUS_COLORS[PredictedFeatureStatus.ACCEPTED],
  red: PREDICTED_LAYER_STATUS_COLORS[PredictedFeatureStatus.REJECTED],
  purple: PREDICTED_LAYER_STATUS_COLORS[PredictedFeatureStatus.UNTOUCHED],
};

/**
 * The draggable grid is a fixed N×N block of tiles. The cell COUNT never
 * changes — instead the on-screen size of the grid changes with the selected
 * resolution's tile zoom: higher resolution → finer/smaller tiles → the grid
 * (and its tile boundaries) shrinks; lower resolution → larger tiles → it
 * grows. The map is never zoomed for this. This same N×N tile block is exactly
 * what gets sent to the prediction backend.
 *
 * Controlled by the VITE_FAIR_GRID_SIZE environment variable (must be a
 * positive integer). Defaults to 5 if the variable is absent or invalid.
 */
export const TRY_FAIR_GRID_SIZE = parseIntEnv(ENVS.TRY_FAIR_GRID_SIZE, 5);

/**
 * Toggles the animated camera "fly to" when the Try fAIr map fits to the grid
 * (on imagery selection, refresh, and resolution changes). When "true" the
 * camera eases to the grid; when "false" it jumps instantly (duration 0),
 * which is useful for low-powered devices or to avoid motion.
 *
 * Controlled by VITE_TRY_FAIR_FLY_TO_ANIMATION. Defaults to "true" (animated).
 */
export const TRY_FAIR_FLY_TO_ANIMATION: boolean =
  parseStringEnv(ENVS.TRY_FAIR_FLY_TO_ANIMATION, "true") === "true";

/**
 * The URL to the production environment of fAIr.
 */
export const FAIR_PROD_URL: string = parseStringEnv(
  ENVS.FAIR_PROD_URL,
  "https://fair.hotosm.org/",
);

/**
 * PMTiles archive holding the pre-binned imagery coverage grid: count-per-cell
 * squares with an aggregated image bbox each. Drives the density grid in the
 * imagery picker. Mirrors imagery.hotosm.org/browse's global-coverage.pmtiles.
 */
export const HOT_IMAGERY_DENSITY_PMTILES_URL: string = parseStringEnv(
  ENVS.HOT_IMAGERY_DENSITY_PMTILES_URL,
  "https://s3.amazonaws.com/oin-hotosm-prod/global-coverage.pmtiles",
);

/**
 * Vector layer name inside the density PMTiles archive.
 */
export const HOT_IMAGERY_DENSITY_SOURCE_LAYER: string = parseStringEnv(
  ENVS.HOT_IMAGERY_DENSITY_SOURCE_LAYER,
  "density",
);

/**
 * The STAC API for HOT's imagery browser (imagery.hotosm.org). Used to search
 * OpenAerialMap imagery by bounding box in the try-fAIr imagery picker.
 */
export const HOT_IMAGERY_STAC_API_URL: string = parseStringEnv(
  ENVS.HOT_IMAGERY_STAC_API_URL,
  "https://api.imagery.hotosm.org/stac",
);

/**
 * The raster (titiler) API for HOT's imagery browser. Used to render imagery
 * items from the STAC catalog as XYZ tiles on the map.
 */
export const HOT_IMAGERY_RASTER_API_URL: string = parseStringEnv(
  ENVS.HOT_IMAGERY_RASTER_API_URL,
  "https://tiles.imagery.hotosm.org/raster",
);

/**
 * The STAC collection id holding the OpenAerialMap imagery items.
 */
export const HOT_IMAGERY_COLLECTION_ID: string = parseStringEnv(
  ENVS.HOT_IMAGERY_COLLECTION_ID,
  "openaerialmap",
);

/**
 * The Nominatim geocoding API used by the imagery location search.
 */
export const NOMINATIM_API_URL: string = parseStringEnv(
  ENVS.NOMINATIM_API_URL,
  "https://nominatim.openstreetmap.org",
);

/** Maximum successful predictions retained in each mapping project. */
export const PREDICTION_HISTORY_LIMIT = Math.max(
  1,
  parseIntEnv(ENVS.PREDICTION_HISTORY_LIMIT, 5),
);

/** Largest saved result in JSON characters: a full history stays under the backend's default 2 MiB USER_STATE_MAX_BYTES. */
export const SAVED_PREDICTION_MAX_LENGTH = Math.floor(
  (2 * 1024 * 1024 * 0.9) / PREDICTION_HISTORY_LIMIT,
);

export const RAW_DATA_API_URL = "https://api-prod.raw-data.hotosm.org/v1";

export const POSTPASS_API_URL = "https://postpass.geofabrik.de/api/interpreter";

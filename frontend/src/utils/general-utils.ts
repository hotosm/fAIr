import {
  BACKUP_VIDEO_URL,
  FAIR_MODELS_BASE_PATH,
  PREDICTION_API_FILE_EXTENSIONS,
} from "@/config";
import { isAxiosError, isCancel } from "axios";
import { BASE_MODELS } from "@/enums";
import { useToastNotification } from "@/hooks/use-toast-notification";
import { TModelDetails } from "@/types";
import { extractYouTubeVideoId } from "./regex-utils";
import { UpdateCoverImage } from "@/assets/images";

export const NETWORK_ERROR_MESSAGE =
  "fAIr can't be reached right now. Check your connection and try again.";

export const isNetworkError = (error: unknown): boolean =>
  isAxiosError(error) && !error.response && !isCancel(error);

export const shouldToastBackgroundQueryError = (
  error: unknown,
  hasCachedData: boolean,
): boolean => hasCachedData && !isNetworkError(error);

export const BUSY_ERROR_MESSAGE = "Too many requests. Try again later.";

export const SERVER_ERROR_MESSAGE =
  "Something went wrong on the server. Try again in a minute.";

const DEFAULT_ERROR_MESSAGE = "Something went wrong. Try again.";

const firstFieldError = (details: unknown): string | undefined => {
  if (!details || typeof details !== "object" || Array.isArray(details))
    return undefined;
  const first = Object.values(details)[0];
  if (Array.isArray(first))
    return typeof first[0] === "string" ? first[0] : undefined;
  return typeof first === "string" ? first : undefined;
};

/** Shows an error as a toast; raw server text and status lines never reach the user. */
export const showErrorToast = (
  error: any | undefined = undefined,
  customMessage: string | undefined = undefined,
) => {
  const toast = useToastNotification();
  const status: number | undefined = error?.response?.status;
  const data = error?.response?.data;
  const fieldError = firstFieldError(data?.error?.details);
  let message = DEFAULT_ERROR_MESSAGE;
  if (typeof error === "string" && !customMessage) {
    message = error;
  } else if (isNetworkError(error)) {
    message = NETWORK_ERROR_MESSAGE;
  } else if (status === 429) {
    message = BUSY_ERROR_MESSAGE;
  } else if (customMessage) {
    message = customMessage;
  } else if (status !== undefined && status >= 500) {
    message = SERVER_ERROR_MESSAGE;
  } else if (data && typeof data !== "object") {
    // A gateway or proxy error page is markup, not a message for the user.
    if (!String(data).trimStart().startsWith("<")) message = data;
  } else if (Array.isArray(data?.error?.details) && data.error.details.length) {
    message = data.error.details[0];
  } else if (fieldError) {
    message = fieldError;
  } else if (data?.error && typeof data.error !== "object") {
    message = data.error;
  } else if (data?.message) {
    message = data.message;
  } else if (data?.detail && typeof data.detail !== "object") {
    message = data.detail;
  } else if (data?.[0]) {
    message = data[0];
  } else if (!isAxiosError(error) && error?.message) {
    message = error.message;
  }
  toast(message, "danger");
};

/**
 * Displays a success message as a toast notification.
 *
 * @param {string} message - Optional. The message that will be displayed as the toast notification.
 */
export const showSuccessToast = (message: string = "") => {
  const toast = useToastNotification();
  toast(message, "success");
};

/**
 * Displays a warning message as a toast notification.
 *
 * @param {string} message - Optional. The message that will be displayed as the toast notification.
 */
export const showWarningToast = (message: string = "", duration?: number) => {
  const toast = useToastNotification();
  toast(message, "warning", duration);
};

/**
 * Generate a unique UUID4.
 * // reference: https://github.com/JamesLMilner/terra-draw/blob/main/src/util/id.ts
 * @returns {string} Returns the generate uuid4.
 */
export const uuid4 = function (): string {
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, function (c) {
    const r = (Math.random() * 16) | 0,
      v = c == "x" ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
};

/**
 *
 * @param modelInfo - The model information object containing dataset ID, training ID, and base model.
 * @returns {string} - The constructed model checkpoint path.
 */
export const constructModelCheckpointPath = (
  modelInfo: TModelDetails,
): string => {
  const datasetId = modelInfo?.dataset?.id;
  const trainingId = modelInfo?.published_training;
  const fileExtension =
    PREDICTION_API_FILE_EXTENSIONS[modelInfo?.base_model as BASE_MODELS];

  if (!datasetId || !trainingId || !fileExtension) {
    throw new Error(
      "Invalid modelInfo provided. Ensure dataset ID, training ID, and base model are defined.",
    );
  }
  // move to environment variable - /mnt/efsmount/data/trainings
  return `${FAIR_MODELS_BASE_PATH}/trainings/dataset_${datasetId}/output/training_${trainingId}/checkpoint${fileExtension}`;
};

/**
 * Opens the provided URL in a new browser tab.
 * Useful for downloading files or navigating to external resources.
 *
 * @param url The full URL to open
 */

/**
 * Opens the provided URL in a new browser tab.
 * Useful for downloading files or navigating to external resources.
 *
 * @param url The full URL to open
 */
export const downloadFile = (url: string) => {
  window.open(url, "_blank");
};

/**
 * Downloads a remote file and saves it under `filename` instead of opening it
 * in a new tab. Presigned S3 URLs (e.g. a prediction's `.geojson` asset) are
 * served inline, so `window.open` would just render them; fetching the blob and
 * triggering an anchor download forces a real save. Falls back to opening the
 * URL directly when the fetch is blocked (e.g. CORS).
 */
export const downloadFileAs = async (url: string, filename: string) => {
  try {
    const response = await fetch(url);
    if (!response.ok) throw new Error(String(response.status));
    const blob = await response.blob();
    const objectUrl = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = objectUrl;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(objectUrl);
  } catch {
    window.open(url, "_blank", "noopener,noreferrer");
  }
};

export const getValidVideoUrl = (url: string): string => {
  const videoId = extractYouTubeVideoId(url);
  return videoId ? url : BACKUP_VIDEO_URL;
};

/**
 * Gets the YouTube thumbnail URL from a video URL
 */
export const getYouTubeThumbnail = (url: string): string => {
  const validUrl = getValidVideoUrl(url);
  const videoId = extractYouTubeVideoId(validUrl);
  // Use maxresdefault for highest quality, falls back to hqdefault
  return videoId
    ? `https://img.youtube.com/vi/${videoId}/maxresdefault.jpg`
    : UpdateCoverImage; //fallback image
};

export const getYouTubeEmbedUrl = (url: string) => {
  const match = url.match(/(?:youtube\.com\/watch\?v=|youtu\.be\/)([\w-]+)/);
  const videoId = match ? match[1] : null;
  return videoId
    ? `https://www.youtube.com/embed/${videoId}?rel=0&modestbranding=1`
    : BACKUP_VIDEO_URL; // fallback
};

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { TRY_FAIR_MODEL_INPUTS_LOCAL_STORAGE_KEY } from "@/config";
import { ImagerySource, TileServiceType } from "@/enums";
import { getTMSTileJSON } from "@/features/model-creation/api/get-tms-tilejson";
import {
  getImageryItem,
  getImageryPredictionTileUrl,
  getImageryTileJSONUrl,
  IMAGERY_COLLECTIONS,
  imageryItemKey,
  type OAMImageryItem,
  parseImageryItemKey,
} from "@/features/try-fair/api/hot-imagery";
import { isGeoJSONSource } from "@/features/try-fair/hooks/use-try-fair-params";
import type { ImagerySelection } from "@/features/try-fair/types/imagery-types";
import {
  DEFAULT_GEOJSON_SOURCE,
  type GeoJSONSource,
} from "@/features/try-fair/utils/model-inputs";
import { getTileServerTypeFromURL } from "@/utils/regex-utils";
import { getLocalStorageValue, setLocalStorageValue } from "@/utils/storage";

/** An applied imagery input (an imagery item key or a custom tile URL) and the main imagery it was picked with. */
export type StoredImagery = { main: string } & (
  | { source: ImagerySource.OPEN_AERIAL_MAP; item: string }
  | {
      source: ImagerySource.CUSTOM;
      url: string;
      tileServiceType: TileServiceType;
    }
);

type StoredInputs = Record<string, StoredImagery | GeoJSONSource>;

const TILE_SERVICE_TYPES = Object.values(TileServiceType) as string[];

const isStoredImagery = (value: unknown): value is StoredImagery => {
  if (!value || typeof value !== "object") return false;
  const entry = value as Record<string, unknown>;
  if (typeof entry.main !== "string") return false;
  return entry.source === ImagerySource.OPEN_AERIAL_MAP
    ? typeof entry.item === "string" &&
        entry.item.length > 0 &&
        parseImageryItemKey(entry.item).collection in IMAGERY_COLLECTIONS
    : entry.source === ImagerySource.CUSTOM &&
        typeof entry.url === "string" &&
        typeof entry.tileServiceType === "string" &&
        TILE_SERVICE_TYPES.includes(entry.tileServiceType);
};

const readStored = (modelId: string): StoredInputs => {
  const raw = getLocalStorageValue(
    TRY_FAIR_MODEL_INPUTS_LOCAL_STORAGE_KEY(modelId),
  );
  if (!raw) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as StoredInputs)
      : {};
  } catch (error) {
    // A corrupt entry (SyntaxError) is treated as nothing remembered.
    if (error instanceof SyntaxError) return {};
    throw error;
  }
};

const writeStored = (
  modelId: string,
  key: string,
  value: StoredImagery | GeoJSONSource | null,
) => {
  const { [key]: _previous, ...others } = readStored(modelId);
  setLocalStorageValue(
    TRY_FAIR_MODEL_INPUTS_LOCAL_STORAGE_KEY(modelId),
    JSON.stringify(value ? { ...others, [key]: value } : others),
  );
};

/** The remembered inputs the model still declares, checked like a shared link's. */
export const readModelInputs = (
  modelId: string,
  imageryNames: string[],
  geoJSONKeys: string[],
): {
  imagery: Record<string, StoredImagery>;
  sources: Record<string, GeoJSONSource>;
} => {
  const stored = readStored(modelId);
  const imagery: Record<string, StoredImagery> = {};
  const sources: Record<string, GeoJSONSource> = {};
  for (const name of imageryNames) {
    if (isStoredImagery(stored[name])) imagery[name] = stored[name];
  }
  for (const key of geoJSONKeys) {
    const source = stored[key];
    if (isGeoJSONSource(source)) sources[key] = source;
  }
  return { imagery, sources };
};

/** The tile URL the model downloads for an imagery input, or null if a TileJSON lists none. */
export const inputImageryTileUrl = async (
  selection: ImagerySelection,
): Promise<string | null> => {
  if (selection.source === ImagerySource.OPEN_AERIAL_MAP) {
    return getImageryPredictionTileUrl(
      selection.item.id,
      selection.item.assetName,
      selection.item.collection,
    );
  }
  if (selection.tileServiceType !== TileServiceType.TILEJSON) {
    return selection.tileUrl;
  }
  // The model downloads {z}/{x}/{y} tiles, which a TileJSON lists under "tiles".
  const tiles: unknown = (await getTMSTileJSON(selection.tileUrl))?.tiles;
  return Array.isArray(tiles) && typeof tiles[0] === "string" ? tiles[0] : null;
};

const toStored = (selection: ImagerySelection, main: string): StoredImagery =>
  selection.source === ImagerySource.OPEN_AERIAL_MAP
    ? { main, source: selection.source, item: imageryItemKey(selection.item) }
    : {
        main,
        source: selection.source,
        url: selection.tileUrl,
        tileServiceType: selection.tileServiceType,
      };

const toSelection = async (
  entry: StoredImagery,
  signal: AbortSignal,
): Promise<ImagerySelection> => {
  if (entry.source === ImagerySource.CUSTOM) {
    return {
      source: ImagerySource.CUSTOM,
      tileUrl: entry.url,
      tileServiceType: entry.tileServiceType,
      bounds: null,
    };
  }
  const item = await getImageryItem(entry.item, signal);
  return {
    source: ImagerySource.OPEN_AERIAL_MAP,
    item,
    tileUrl: getImageryTileJSONUrl(item.id, item.assetName, item.collection),
    bounds: item.bbox,
  };
};

/** The imagery item a raster tile URL of the HOT imagery catalog shows, as an `imageryItemKey`, or null. */
export const imageryItemKeyFromUrl = (url: string): string | null => {
  // The raster API is served from more than one host, so only the path is matched.
  const match =
    /\/collections\/([^/?#]+)\/items\/([^/?#]+)\//.exec(url) ??
    /\/collections\/([^/?#]+)\/tiles\/[^?#]*\?(?:[^#]*&)?ids=([^&,#]+)(?:[&#]|$)/.exec(
      url,
    );
  if (!match || !(match[1] in IMAGERY_COLLECTIONS)) return null;
  try {
    return imageryItemKey({
      collection: match[1],
      id: decodeURIComponent(match[2]),
    });
  } catch (error) {
    // A malformed escape (URIError) in a shared link is not a catalog item.
    if (error instanceof URIError) return null;
    throw error;
  }
};

/** The selection each applied tile URL stands for, by input name: its catalog item, else custom imagery; null while loading. */
export const useAppliedImagerySelections = (
  urls: Record<string, string>,
): Record<string, ImagerySelection | null> => {
  const [items, setItems] = useState<Record<string, OAMImageryItem | null>>({});
  const requested = useRef(new Set<string>());
  const urlsKey = JSON.stringify(urls);
  const keys = [
    ...new Set(
      Object.values(urls)
        .map(imageryItemKeyFromUrl)
        .filter((key): key is string => key !== null),
    ),
  ];
  const keysKey = keys.join("\n");

  useEffect(() => {
    for (const key of keysKey ? keysKey.split("\n") : []) {
      if (requested.current.has(key)) continue;
      requested.current.add(key);
      getImageryItem(key)
        .then((item) => setItems((current) => ({ ...current, [key]: item })))
        .catch((error: unknown) => {
          // An item that can't be fetched shows as custom imagery with its URL.
          console.error(error);
          setItems((current) => ({ ...current, [key]: null }));
        });
    }
  }, [keysKey]);

  return useMemo(() => {
    const parsed = JSON.parse(urlsKey) as Record<string, string>;
    return Object.fromEntries(
      Object.entries(parsed).map(([name, url]) => {
        const key = imageryItemKeyFromUrl(url);
        const item = key ? items[key] : null;
        if (key && item === undefined) return [name, null];
        return [
          name,
          item
            ? {
                source: ImagerySource.OPEN_AERIAL_MAP,
                item,
                tileUrl: getImageryTileJSONUrl(
                  item.id,
                  item.assetName,
                  item.collection,
                ),
                bounds: item.bbox,
              }
            : {
                source: ImagerySource.CUSTOM,
                tileUrl: url,
                tileServiceType: getTileServerTypeFromURL(url),
                bounds: null,
              },
        ];
      }),
    );
  }, [urlsKey, items]);
};

/** Remembers each model's applied inputs in localStorage and fills the inputs the URL leaves out on load. */
export const useModelInputMemory = ({
  modelId,
  mainImagery,
  imageryNames,
  geoJSONKeys,
  inputImagery,
  inputSources,
  setInputImagery,
  setInputSource,
}: {
  modelId: string | null;
  /** The key of the main imagery shown; remembered imagery inputs are restored only onto the one they were picked with. */
  mainImagery: string | null;
  imageryNames: string[];
  geoJSONKeys: string[];
  inputImagery: Record<string, string>;
  inputSources: Record<string, GeoJSONSource>;
  setInputImagery: (name: string, url: string) => void;
  setInputSource: (key: string, source: GeoJSONSource) => void;
}) => {
  // Read at restore time, so a re-render doesn't restart the restore.
  const urlInputs = useRef({
    inputImagery,
    inputSources,
    setInputImagery,
    setInputSource,
  });
  urlInputs.current = {
    inputImagery,
    inputSources,
    setInputImagery,
    setInputSource,
  };
  const imageryKey = imageryNames.join("\n");
  const geoJSONKey = geoJSONKeys.join("\n");

  useEffect(() => {
    if (!modelId) return;
    const stored = readModelInputs(
      modelId,
      imageryKey ? imageryKey.split("\n") : [],
      geoJSONKey ? geoJSONKey.split("\n") : [],
    );
    const fromUrl = urlInputs.current;
    for (const [key, source] of Object.entries(stored.sources)) {
      if (!(key in fromUrl.inputSources)) fromUrl.setInputSource(key, source);
    }
    const controller = new AbortController();
    for (const [name, entry] of Object.entries(stored.imagery)) {
      if (entry.main !== mainImagery || name in fromUrl.inputImagery) continue;
      toSelection(entry, controller.signal)
        .then(inputImageryTileUrl)
        .then((url) => {
          // An input the user applied while this loaded keeps their choice.
          const current = urlInputs.current;
          if (
            url &&
            !controller.signal.aborted &&
            !(name in current.inputImagery)
          )
            current.setInputImagery(name, url);
        })
        .catch((error: unknown) => {
          // An image that can no longer be fetched is left out, as if never applied.
          if (!controller.signal.aborted) console.error(error);
        });
    }
    return () => controller.abort();
  }, [modelId, mainImagery, imageryKey, geoJSONKey]);

  /** Remembers an imagery input with the key of the main imagery it was picked with, which may not be in the URL yet. */
  const rememberImagery = useCallback(
    (name: string, selection: ImagerySelection, main: string | null) => {
      if (modelId && main)
        writeStored(modelId, name, toStored(selection, main));
    },
    [modelId],
  );

  const rememberSource = useCallback(
    (key: string, source: GeoJSONSource) => {
      if (!modelId) return;
      const isDefault =
        JSON.stringify(source) === JSON.stringify(DEFAULT_GEOJSON_SOURCE);
      writeStored(modelId, key, isDefault ? null : source);
    },
    [modelId],
  );

  /** Forgets the imagery inputs, which only fit the main imagery they were picked with. */
  const forgetImagery = useCallback(() => {
    if (!modelId) return;
    for (const name of imageryKey ? imageryKey.split("\n") : []) {
      writeStored(modelId, name, null);
    }
  }, [modelId, imageryKey]);

  return { rememberImagery, rememberSource, forgetImagery };
};

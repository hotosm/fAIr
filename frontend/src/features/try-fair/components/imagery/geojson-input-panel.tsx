import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import turfBbox from "@turf/bbox";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/form";
import { CloseIcon, FileUploadIcon, RefreshIcon } from "@/components/ui/icons";
import {
  ButtonVariant,
  INPUT_TYPES,
  SHOELACE_SELECT_SIZES,
  SHOELACE_SIZES,
} from "@/enums";
import type { BBOX, TOfflinePrediction } from "@/types";
import { cn, showErrorToast } from "@/utils";
import { useAuth } from "@/app/providers/auth-provider";
import { useInfiniteQuery } from "@tanstack/react-query";
import { getPredictions } from "@/features/user-profile/api/get-predictions";
import { PAGE_LIMIT } from "@/components/shared/pagination";
import useDebounce from "@/hooks/use-debounce";
import {
  getModelUsed,
  getPredictionName,
} from "@/features/user-profile/components/overview/map-request-fields";
import { RadioDot } from "@/features/try-fair/components/model-picker/model-picker-badges";
import {
  fetchFeatureCollection,
  fetchOSMFeatures,
  mapRequestGeoJSONUrl,
  uploadGeoJSONInput,
} from "@/features/try-fair/api/model-input-sources";
import {
  countFeaturesByTag,
  DEFAULT_GEOJSON_SOURCE,
  errorText,
  GeoJSONInput,
  GeoJSONSource,
  isHttpsUrl,
  OSMSourceKind,
  osmTagRows,
  osmTagsFromRows,
  parseOSMTag,
  sourceOSMTags,
} from "@/features/try-fair/utils/model-inputs";
import {
  ModelInputPreviewMap,
  type PreviewArea,
} from "./model-input-preview-map";

type Kind = "osm" | "map-request" | "file-or-link";

const KINDS: { value: Kind; label: string }[] = [
  { value: "osm", label: "OpenStreetMap" },
  { value: "map-request", label: "My map request" },
  { value: "file-or-link", label: "File or link" },
];

const OSM_SOURCES: { value: OSMSourceKind; name: string; from: string }[] = [
  { value: "raw-data", name: "Raw Data API", from: "the Raw Data API" },
  { value: "postpass", name: "Postpass", from: "Postpass" },
];

type Preview = {
  collection: GeoJSON.FeatureCollection;
  from: string;
  at: number;
  countsByTag?: Record<string, number>;
};

const kindOf = (source: GeoJSONSource): Kind =>
  source.source === "raw-data" || source.source === "postpass"
    ? "osm"
    : source.source === "map-request"
      ? "map-request"
      : "file-or-link";

const countLabel = (count: number, items: string) =>
  `${count} ${count === 1 ? items.replace(/s$/, "") : items}`;

const timeAgo = (at: number, now: number) => {
  const minutes = Math.floor((now - at) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? "" : "s"} ago`;
  const hours = Math.floor(minutes / 60);
  return `${hours} hour${hours === 1 ? "" : "s"} ago`;
};

const countInArea = (collection: GeoJSON.FeatureCollection, area: BBOX) =>
  collection.features.filter((feature) => {
    if (!feature.geometry) return false;
    const [west, south, east, north] = turfBbox(feature);
    return (
      west <= area[2] && east >= area[0] && south <= area[3] && north >= area[1]
    );
  }).length;

const shapeOf = (input: GeoJSONInput) => {
  const shape =
    input.geometryType === "line"
      ? "lines"
      : input.geometryType === "point"
        ? "points"
        : "polygons";
  return input.items === "features"
    ? shape
    : `${input.items.replace(/s$/, "")} ${shape}`;
};

const LOAD_ERRORS: Record<Kind, string> = {
  osm: "Couldn't fetch from OpenStreetMap. Try again.",
  "map-request": "Couldn't load this result. Try again.",
  "file-or-link":
    "Couldn't load this GeoJSON. Check that the link is public or choose another file.",
};

export const GeoJSONInputPanel = ({
  input,
  value,
  onApply,
  bbox,
  area,
  areaPending = false,
  imageryUrl,
  submitLabel,
  disabled = false,
  actionsTarget,
}: {
  input: GeoJSONInput;
  value: GeoJSONSource;
  onApply: (source: GeoJSONSource) => void;
  /** The submit button's content, such as "Next" or "Apply". */
  submitLabel: React.ReactNode;
  /** Keeps the submit button off, as when another required input is still empty. */
  disabled?: boolean;
  /** Where the submit button goes, such as the dialog's floating actions. */
  actionsTarget: HTMLElement | null;
  bbox: BBOX | null;
  area?: PreviewArea;
  /** The picked imagery is not applied yet, so the area to fetch is not known. */
  areaPending?: boolean;
  imageryUrl?: string;
}) => {
  const [kind, setKind] = useState<Kind>(kindOf(value));
  const [tagRows, setTagRows] = useState(() =>
    osmTagRows(sourceOSMTags(input, value)),
  );
  const [newTag, setNewTag] = useState("");
  const [editingRow, setEditingRow] = useState<string | null>(null);
  const [osmKind, setOsmKind] = useState<OSMSourceKind>(
    value.source === "postpass" ? "postpass" : "raw-data",
  );
  const [mapRequest, setMapRequest] = useState(
    value.source === "map-request" ? { id: value.id, name: value.name } : null,
  );
  const [link, setLink] = useState(value.source === "link" ? value.url : "");
  const [file, setFile] = useState<File | null>(null);
  const [fileOrLink, setFileOrLink] = useState<"file" | "link">(
    value.source === "file" ? "file" : "link",
  );
  const [previews, setPreviews] = useState<Partial<Record<Kind, Preview>>>({});
  const [errors, setErrors] = useState<Partial<Record<Kind, string>>>({});
  const [busy, setBusy] = useState<Kind | "upload" | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const abortRef = useRef<AbortController | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const tagInputRef = useRef<HTMLInputElement>(null);
  const noun = input.noun;

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => {
      window.clearInterval(timer);
      abortRef.current?.abort();
    };
  }, []);

  const load = async (
    target: Kind,
    read: (signal: AbortSignal) => Promise<GeoJSON.FeatureCollection>,
    from: string,
    tags?: ReturnType<typeof osmTagsFromRows>,
  ) => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setBusy(target);
    setErrors((current) => ({ ...current, [target]: undefined }));
    try {
      const collection = await read(controller.signal);
      if (controller.signal.aborted) return;
      setPreviews((current) => ({
        ...current,
        [target]: {
          collection,
          from,
          at: Date.now(),
          countsByTag: tags && countFeaturesByTag(collection, tags),
        },
      }));
      setNow(Date.now());
    } catch (error) {
      if (controller.signal.aborted) return;
      setPreviews((current) => ({ ...current, [target]: undefined }));
      setErrors((current) => ({
        ...current,
        [target]: errorText(error, LOAD_ERRORS[target]),
      }));
    } finally {
      if (abortRef.current === controller) setBusy(null);
    }
  };

  const osmSource = OSM_SOURCES.find(({ value }) => value === osmKind)!;
  const fetchOSM = () => {
    const tags = osmTagsFromRows(tagRows);
    const { geometryType } = input;
    if (!bbox || !geometryType) return;
    void load(
      "osm",
      (signal) => fetchOSMFeatures(osmKind, tags, geometryType, bbox, signal),
      osmSource.from,
      tags,
    );
  };

  const loadMapRequest = (request: { id: number; name: string }) => {
    setMapRequest(request);
    void load(
      "map-request",
      async (signal) =>
        fetchFeatureCollection(await mapRequestGeoJSONUrl(request.id), signal),
      `map request #${request.id}`,
    );
  };

  const clearMapRequest = () => {
    abortRef.current?.abort();
    setBusy(null);
    setMapRequest(null);
    setPreviews((current) => ({ ...current, "map-request": undefined }));
    setErrors((current) => ({ ...current, "map-request": undefined }));
  };

  const loadLink = (url: string) => {
    setFileOrLink("link");
    void load(
      "file-or-link",
      (signal) => fetchFeatureCollection(url, signal),
      "the link",
    );
  };

  const loadFile = (picked: File) => {
    setFile(picked);
    setLink("");
    setFileOrLink("file");
    void load(
      "file-or-link",
      async () => {
        const data = JSON.parse(await picked.text());
        if (data?.type !== "FeatureCollection" || !Array.isArray(data.features))
          throw new Error(
            "This file is not a GeoJSON FeatureCollection. Choose another file.",
          );
        return data as GeoJSON.FeatureCollection;
      },
      picked.name,
    );
  };

  // Show what the model already reads; OpenStreetMap waits for Fetch.
  useEffect(() => {
    if (value.source === "map-request")
      loadMapRequest({ id: value.id, name: value.name });
    else if (value.source === "link" || value.source === "file")
      void load(
        "file-or-link",
        (signal) => fetchFeatureCollection(value.url, signal),
        value.source === "link" ? "the link" : value.name,
      );
  }, []);

  const clearOSMPreview = () =>
    setPreviews((current) => ({ ...current, osm: undefined }));

  const addTag = () => {
    const tag = parseOSMTag(newTag);
    setEditingRow(null);
    if (!tag) return;
    const row = osmTagRows(Object.fromEntries([tag]))[0];
    setNewTag("");
    if (tagRows.includes(row)) return;
    setTagRows((rows) => [
      ...rows.filter(
        (current) =>
          current !== editingRow && parseOSMTag(current)?.[0] !== tag[0],
      ),
      row,
    ]);
    clearOSMPreview();
  };

  const tags = osmTagsFromRows(tagRows);
  const linkUrl = link.trim();
  const draft: GeoJSONSource | null =
    kind === "osm"
      ? tagRows.length === 0
        ? null
        : JSON.stringify(tags) === JSON.stringify(input.osmTags)
          ? { source: osmKind }
          : { source: osmKind, tags }
      : kind === "map-request"
        ? mapRequest && { source: "map-request", ...mapRequest }
        : fileOrLink === "file"
          ? file
            ? previews["file-or-link"]
              ? { source: "file", url: "", name: file.name }
              : null
            : value.source === "file"
              ? value
              : null
          : isHttpsUrl(linkUrl)
            ? { source: "link", url: linkUrl }
            : null;
  const apply = async () => {
    if (!draft) return;
    if (draft.source !== "file" || !file) {
      onApply(draft);
      return;
    }
    setBusy("upload");
    try {
      onApply({ ...draft, url: await uploadGeoJSONInput(file) });
    } catch (error) {
      showErrorToast(
        error,
        "Couldn't upload this file. It must be a GeoJSON FeatureCollection of up to 10 MB.",
      );
    } finally {
      setBusy(null);
    }
  };

  const reset = () => {
    abortRef.current?.abort();
    setBusy(null);
    setKind("osm");
    setTagRows(osmTagRows(input.osmTags));
    setNewTag("");
    setOsmKind("raw-data");
    setMapRequest(null);
    setLink("");
    setFile(null);
    setFileOrLink("link");
    setPreviews({});
    setErrors({});
  };

  const preview = previews[kind];
  const previewLabel = preview
    ? `${countLabel(bbox ? countInArea(preview.collection, bbox) : preview.collection.features.length, input.items)} in the selected area`
    : "Preview";
  const loadedLine = preview
    ? `${kind === "osm" ? "Fetched" : "Loaded"} ${countLabel(preview.collection.features.length, input.items)} from ${preview.from}${kind === "osm" ? `, ${timeAgo(preview.at, now)}` : ""}.`
    : null;
  const status =
    busy === kind
      ? kind === "osm"
        ? `Fetching from ${osmSource.from}…`
        : "Loading…"
      : (errors[kind] ??
        loadedLine ??
        (kind === "osm"
          ? areaPending
            ? `Apply the imagery to fetch ${noun} for its area.`
            : "Fetch to see what the selected area holds."
          : kind === "map-request"
            ? null
            : "Load to see it on the map."));
  const nounTitle = `${noun.charAt(0).toUpperCase()}${noun.slice(1)}`;

  return (
    <div className="flex h-full min-h-0 flex-col gap-4">
      <div
        role="radiogroup"
        aria-label={`${input.label} source`}
        className="mx-auto grid w-full max-w-[900px] shrink-0 grid-cols-1 gap-3 sm:grid-cols-3"
      >
        {KINDS.map((option) => {
          const checked = kind === option.value;
          return (
            <button
              key={option.value}
              type="button"
              role="radio"
              aria-checked={checked}
              onClick={() => setKind(option.value)}
              className={cn(
                "flex items-center justify-between gap-2 rounded-lg border px-4 py-2.5 text-left text-sm text-dark transition-colors",
                checked
                  ? "border-primary bg-white"
                  : "border-transparent bg-frosted-blue hover:border-gray-border",
              )}
            >
              {option.label}
              <RadioDot selected={checked} />
            </button>
          );
        })}
      </div>

      <div className="grid min-h-0 flex-1 gap-5 overflow-y-auto md:grid-cols-[minmax(0,280px)_minmax(0,1fr)] lg:grid-cols-[minmax(0,360px)_minmax(0,1fr)] md:grid-rows-[minmax(0,1fr)] md:overflow-visible">
        <div className="flex min-w-0 flex-col gap-3 text-dark md:min-h-0 md:overflow-y-auto">
          {kind === "osm" && (
            <>
              <p className="text-xs">Tags</p>
              <ul
                aria-label="OpenStreetMap tags"
                className="flex flex-col gap-1.5"
              >
                {tagRows.map((row) => {
                  const [key, values] = parseOSMTag(row) ?? [row, []];
                  const found = preview?.countsByTag?.[key];
                  return (
                    <li
                      key={row}
                      className="flex items-center justify-between gap-3 rounded-lg bg-frosted-blue px-3 py-2.5 text-xs hover:bg-off-white"
                    >
                      <button
                        type="button"
                        title={`Edit ${row}`}
                        onMouseDown={(event) => event.preventDefault()}
                        onClick={() => {
                          setNewTag(row);
                          setEditingRow(row);
                          tagInputRef.current?.focus();
                        }}
                        className="-mx-2 -my-2.5 min-w-0 break-all rounded px-2 py-2.5 text-left focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary"
                      >
                        {values.length > 3
                          ? `${key}=${values[0]} +${values.length - 1}`
                          : row}
                      </button>
                      <span className="flex shrink-0 items-center gap-3 text-grey">
                        {found !== undefined && <span>{found} found</span>}
                        <button
                          type="button"
                          aria-label={`Remove ${row}`}
                          onClick={() => {
                            setTagRows((rows) =>
                              rows.filter((current) => current !== row),
                            );
                            clearOSMPreview();
                          }}
                          className="-m-1.5 rounded p-1.5 text-dark focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary"
                        >
                          <CloseIcon className="size-3" />
                        </button>
                      </span>
                    </li>
                  );
                })}
                <li>
                  <input
                    ref={tagInputRef}
                    aria-label="Add a tag"
                    value={newTag}
                    onChange={(event) => setNewTag(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") {
                        event.preventDefault();
                        addTag();
                      }
                    }}
                    onBlur={addTag}
                    placeholder="Add a tag, for example building=yes"
                    className="w-full rounded-lg bg-frosted-blue px-3 py-2.5 text-xs outline-none placeholder:text-grey hover:bg-off-white focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary"
                  />
                </li>
              </ul>
              <div className="flex items-end gap-2">
                <Select
                  label="Fetch from"
                  options={OSM_SOURCES}
                  defaultValue={osmKind}
                  handleChange={(next) => {
                    setOsmKind(next as OSMSourceKind);
                    clearOSMPreview();
                  }}
                  size={SHOELACE_SELECT_SIZES.MEDIUM}
                  className="flex-1"
                />
                <div className="w-[100px] shrink-0">
                  <Button
                    variant={ButtonVariant.DARK}
                    size="medium"
                    rounded
                    capitalize={false}
                    fontSize="12px"
                    disabled={
                      busy === "osm" ||
                      !bbox ||
                      areaPending ||
                      !input.geometryType ||
                      tagRows.length === 0
                    }
                    onClick={fetchOSM}
                  >
                    {preview ? "Fetch again" : "Fetch"}
                  </Button>
                </div>
              </div>
            </>
          )}

          {kind === "map-request" && (
            <MapRequestList
              selected={mapRequest}
              onSelect={loadMapRequest}
              onClear={clearMapRequest}
            />
          )}

          {kind === "file-or-link" && (
            <>
              <p className="text-xs leading-relaxed text-grey">
                GeoJSON with {shapeOf(input)} over the selected area.
              </p>
              <div
                onDragOver={(event) => event.preventDefault()}
                onDrop={(event) => {
                  event.preventDefault();
                  const dropped = event.dataTransfer.files?.[0];
                  if (dropped) loadFile(dropped);
                }}
                className="flex flex-col items-center gap-2 rounded-lg border border-dashed border-gray-border bg-off-white px-4 py-6 text-center text-xs"
              >
                <FileUploadIcon className="size-5" />
                <span>
                  {fileOrLink !== "file"
                    ? ""
                    : file
                      ? `${file.name}. `
                      : value.source === "file"
                        ? `${value.name}. `
                        : ""}
                  Drop a file here or{" "}
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="text-primary underline"
                  >
                    browse
                  </button>
                </span>
                <input
                  ref={fileInputRef}
                  type="file"
                  aria-label={`${nounTitle} file`}
                  accept=".geojson,.json,application/geo+json,application/json"
                  onChange={(event) => {
                    const picked = event.target.files?.[0];
                    if (picked) loadFile(picked);
                    event.target.value = "";
                  }}
                  className="hidden"
                />
              </div>
              <p className="text-center text-xs text-grey">or paste a link</p>
              <div className="flex items-center gap-2">
                <Input
                  type={INPUT_TYPES.URL}
                  value={link}
                  handleInput={(event) => {
                    setLink(event.target.value);
                    setFileOrLink("link");
                  }}
                  placeholder="https://"
                  ariaLabel={`${nounTitle} link`}
                  size={SHOELACE_SIZES.MEDIUM}
                  showBorder
                  className="min-w-0 flex-1"
                />
                <div className="w-[100px] shrink-0">
                  <Button
                    variant={ButtonVariant.DARK}
                    size="medium"
                    rounded
                    capitalize={false}
                    fontSize="12px"
                    disabled={busy === kind || !isHttpsUrl(linkUrl)}
                    onClick={() => loadLink(linkUrl)}
                  >
                    {preview && fileOrLink === "link" ? "Load again" : "Load"}
                  </Button>
                </div>
              </div>
              {linkUrl && !isHttpsUrl(linkUrl) && (
                <p className="text-xs text-primary">
                  Enter a full https:// link.
                </p>
              )}
            </>
          )}

          {status && (
            <p
              role="status"
              className={cn(
                "text-xs",
                errors[kind] ? "text-primary" : "text-grey",
              )}
            >
              {status}
            </p>
          )}
          {(JSON.stringify(draft) !== JSON.stringify(DEFAULT_GEOJSON_SOURCE) ||
            Object.values(previews).some(Boolean)) && (
            <div className="self-start">
              <Button
                variant={ButtonVariant.DEFAULT}
                size="medium"
                rounded
                fontSize="12px"
                onClick={reset}
                disabled={busy === "upload"}
              >
                <RefreshIcon />
                Reset
              </Button>
            </div>
          )}
        </div>

        <ModelInputPreviewMap
          imageryUrl={imageryUrl}
          bbox={bbox}
          area={area}
          features={preview?.collection ?? null}
          isPoints={input.geometryType === "point"}
          label={previewLabel}
        />
      </div>

      {actionsTarget &&
        createPortal(
          <div>
            <Button
              size="medium"
              rounded
              fontSize="12px"
              onClick={() => void apply()}
              disabled={disabled || busy === "upload" || !draft}
            >
              {busy === "upload" ? "Uploading…" : submitLabel}
            </Button>
          </div>,
          actionsTarget,
        )}
    </div>
  );
};

const MapRequestList = ({
  selected,
  onSelect,
  onClear,
}: {
  selected: { id: number; name: string } | null;
  onSelect: (request: { id: number; name: string }) => void;
  onClear: () => void;
}) => {
  const { user } = useAuth();
  const [search, setSearch] = useState("");
  const searchQuery = useDebounce(search.trim(), 300);
  const {
    data,
    isLoading,
    isError,
    hasNextPage,
    fetchNextPage,
    isFetchingNextPage,
  } = useInfiniteQuery({
    queryKey: ["offline-predictions", "model-input", user?.osm_id, searchQuery],
    queryFn: ({ pageParam }) =>
      getPredictions(
        searchQuery || undefined,
        "-id",
        user?.osm_id,
        pageParam,
        "completed",
      ),
    initialPageParam: 0,
    getNextPageParam: (last, pages) =>
      last.hasNext ? pages.length * PAGE_LIMIT : undefined,
    enabled: Boolean(user),
  });
  const loaded = user
    ? (data?.pages ?? [])
        .flatMap((page) => page.results)
        .filter(
          (request: TOfflinePrediction) =>
            request.user?.osm_id === user.osm_id && request.results_ready,
        )
        .map((request: TOfflinePrediction) => ({
          id: request.id,
          name: getPredictionName(request),
          detail: `#${request.id}, ${getModelUsed(request)}`,
        }))
    : [];
  // The applied request stays listed, at the top, when it isn't on a loaded page.
  const requests =
    selected && !searchQuery && !loaded.some(({ id }) => id === selected.id)
      ? [{ ...selected, detail: `#${selected.id}` }, ...loaded]
      : loaded;
  const searchBox = (
    <Input
      value={search}
      handleInput={(event) => setSearch(event.target.value)}
      placeholder="Search"
      ariaLabel="Search my map requests"
      size={SHOELACE_SIZES.MEDIUM}
      clearable
      showBorder
    />
  );
  if (isLoading)
    return (
      <>
        {searchBox}
        <p className="text-xs text-grey">Loading…</p>
      </>
    );
  if (isError)
    return (
      <>
        {searchBox}
        <p className="text-xs text-primary">
          Couldn't load your map requests. Reopen this tab to try again.
        </p>
      </>
    );
  if (requests.length === 0 && !hasNextPage)
    return (
      <>
        {searchBox}
        <p className="text-xs text-grey">
          {searchQuery
            ? "Nothing matches this search."
            : "You don't have a finished map request yet."}
        </p>
      </>
    );
  return (
    <>
      {searchBox}
      <ul
        role="radiogroup"
        aria-label="My map requests"
        className="flex max-h-[292px] flex-col gap-1.5 overflow-y-auto"
      >
        {requests.map((request) => {
          const { name } = request;
          const checked = request.id === selected?.id;
          return (
            <li
              key={request.id}
              className="flex shrink-0 items-stretch overflow-hidden rounded-lg bg-frosted-blue"
            >
              <button
                type="button"
                role="radio"
                aria-checked={checked}
                onClick={() => onSelect({ id: request.id, name })}
                className="flex min-w-0 flex-1 items-center gap-3 px-3 py-2.5 text-left hover:bg-off-white focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary"
              >
                <RadioDot selected={checked} />
                <span className="flex min-w-0 flex-col">
                  <span className="truncate text-xs text-dark">{name}</span>
                  <span className="truncate text-xs text-grey">
                    {request.detail}
                  </span>
                </span>
              </button>
              {checked && (
                <button
                  type="button"
                  aria-label={`Clear ${name}`}
                  onClick={onClear}
                  className="flex w-10 shrink-0 items-center justify-center text-dark hover:bg-off-white focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary"
                >
                  <CloseIcon className="size-3" />
                </button>
              )}
            </li>
          );
        })}
      </ul>
      {hasNextPage && (
        <div>
          <Button
            variant={ButtonVariant.DEFAULT}
            size="medium"
            rounded
            capitalize={false}
            fontSize="12px"
            disabled={isFetchingNextPage}
            onClick={() => void fetchNextPage()}
          >
            {isFetchingNextPage ? "Loading…" : "Show more"}
          </Button>
        </div>
      )}
    </>
  );
};

import { useCallback, useEffect, useRef, useState } from "react";
import { useClickOutside } from "@/hooks/use-click-outside";
import { Spinner } from "@/components/ui/spinner";
import {
  geocodeSuggestions,
  GeocodeResult,
  IMAGERY_COLLECTIONS,
  OAMImageryItem,
  searchImageryByTitle,
} from "@/features/try-fair/api/hot-imagery";
import { showErrorToast } from "@/utils";
import { formatAcquiredAt, formatGsd } from "@/features/try-fair/utils/common";

const DEBOUNCE_MS = 350;

/**
 * Location search for the OpenAerialMap map: type to get debounced Nominatim
 * suggestions and imagery whose name matches, pick a place to frame it or an
 * image to list it. Clearing resets the view (onClear).
 */
export const LocationSearch = ({
  onPick,
  onPickImagery,
  onClear,
  onQueryChange,
}: {
  onPick: (result: GeocodeResult) => void;
  /** Without it, the search suggests places only. */
  onPickImagery?: (item: OAMImageryItem) => void;
  /** Fired when the user clears the search (e.g. to reset the map view). */
  onClear: () => void;
  /** Gets the typed text, and "" once it is cleared or a suggestion picked, to filter an open image list. */
  onQueryChange: (query: string) => void;
}) => {
  const searchesImagery = Boolean(onPickImagery);
  const [query, setQuery] = useState<string>("");
  const [results, setResults] = useState<GeocodeResult[]>([]);
  const [imageryResults, setImageryResults] = useState<OAMImageryItem[]>([]);
  const [loading, setLoading] = useState<boolean>(false);
  const [open, setOpen] = useState<boolean>(false);

  const abortRef = useRef<AbortController | null>(null);
  // A tap outside closes the suggestions, so they don't hide the image list the text filters.
  const rootRef = useClickOutside<HTMLDivElement>(
    useCallback(() => setOpen(false), []),
  );
  const debounceRef = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );

  // Debounced suggestion fetch.
  useEffect(() => {
    if (!query.trim()) {
      setResults([]);
      setImageryResults([]);
      setOpen(false);
      return;
    }
    clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      setLoading(true);
      Promise.allSettled([
        geocodeSuggestions(query.trim(), 5, controller.signal),
        searchesImagery
          ? searchImageryByTitle(query.trim(), 20, controller.signal)
          : Promise.resolve([]),
      ])
        .then(([places, imagery]) => {
          if (controller.signal.aborted) return;
          if (places.status === "rejected")
            showErrorToast(places.reason, "Couldn't search places.");
          if (imagery.status === "rejected")
            showErrorToast(imagery.reason, "Couldn't search imagery.");
          setResults(places.status === "fulfilled" ? places.value : []);
          setImageryResults(
            imagery.status === "fulfilled" ? imagery.value : [],
          );
          setOpen(true);
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false);
        });
    }, DEBOUNCE_MS);
    return () => clearTimeout(debounceRef.current);
  }, [query, searchesImagery]);

  const handlePick = (result: GeocodeResult) => {
    clearTimeout(debounceRef.current);
    abortRef.current?.abort();
    setLoading(false);
    setQuery("");
    onQueryChange("");
    setResults([]);
    setOpen(false);
    onPick(result);
  };

  const handlePickImagery = (item: OAMImageryItem) => {
    clearTimeout(debounceRef.current);
    abortRef.current?.abort();
    setLoading(false);
    setQuery("");
    onQueryChange("");
    setResults([]);
    setImageryResults([]);
    setOpen(false);
    onPickImagery?.(item);
  };

  const handleClear = () => {
    clearTimeout(debounceRef.current);
    abortRef.current?.abort();
    setLoading(false);
    setQuery("");
    onQueryChange("");
    setResults([]);
    setImageryResults([]);
    setOpen(false);
    onClear();
  };

  return (
    <div ref={rootRef} className="relative w-full min-w-0 max-w-[384px]">
      <div className="flex items-center bg-white rounded-lg shadow-md border border-gray-border overflow-hidden">
        <input
          type="text"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            onQueryChange(e.target.value);
          }}
          onFocus={() =>
            results.length + imageryResults.length > 0 && setOpen(true)
          }
          placeholder={
            onPickImagery
              ? "Search for a place, imagery name or id"
              : "Search for a place or drop your area file"
          }
          className="flex-1 px-3 py-2.5 text-sm text-dark outline-none min-w-0"
        />
        {loading && (
          <span className="px-2 shrink-0">
            <Spinner style={{ fontSize: "14px" }} />
          </span>
        )}
        {query && (
          <button
            type="button"
            aria-label="Clear search"
            onClick={handleClear}
            className="px-3 py-2.5  text-grey text-xs hover:text-dark shrink-0"
          >
            clear
          </button>
        )}
      </div>

      {open && results.length + imageryResults.length > 0 && (
        <ul className="absolute z-10 top-full mt-1 left-0 right-0 bg-white rounded-lg shadow-lg border border-gray-border overflow-hidden max-h-80 overflow-y-auto scrollable">
          {results.map((r, i) => (
            <li key={`${r.displayName}-${i}`}>
              <button
                type="button"
                onClick={() => handlePick(r)}
                className="w-full text-left px-3 py-2 text-xs text-dark hover:bg-off-white truncate"
                title={r.displayName}
              >
                {r.displayName}
              </button>
            </li>
          ))}
          {imageryResults.map((item) => (
            <li key={`${item.collection}/${item.id}`}>
              <button
                type="button"
                onClick={() => handlePickImagery(item)}
                className="w-full flex flex-col text-left px-3 py-2 text-xs text-dark hover:bg-off-white"
                title={item.title}
              >
                <span className="w-full flex gap-2">
                  <span className="line-clamp-2 break-words">{item.title}</span>
                  <span className="ml-auto shrink-0 text-grey text-xs">
                    {IMAGERY_COLLECTIONS[item.collection] ?? item.collection}
                  </span>
                </span>
                <span className="text-grey break-words">
                  {[
                    formatAcquiredAt(item),
                    formatGsd(item.gsd),
                    item.catalogId && !item.title.includes(item.catalogId)
                      ? item.catalogId
                      : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

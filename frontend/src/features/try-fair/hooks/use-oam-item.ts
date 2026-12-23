import { useEffect, useState } from "react";
import {
  getImageryItem,
  OAMImageryItem,
} from "@/features/try-fair/api/hot-imagery";

/**
 * Fetches a single imagery STAC item by its key (see `imageryItemKey`).
 * Used to hydrate the imagery selection from a shared URL on page load.
 *
 * Returns `null` while loading or if the item cannot be found.
 */
export const useOAMItem = (
  itemId: string | null,
): { item: OAMImageryItem | null; loading: boolean; error: boolean } => {
  const [item, setItem] = useState<OAMImageryItem | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);

  useEffect(() => {
    if (!itemId) {
      setItem(null);
      setError(false);
      return;
    }

    const controller = new AbortController();
    setLoading(true);
    setError(false);

    getImageryItem(itemId, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) {
          setItem(data);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setError(true);
          setItem(null);
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [itemId]);

  return { item, loading, error };
};

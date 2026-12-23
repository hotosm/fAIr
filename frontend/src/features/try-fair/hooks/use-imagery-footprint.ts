import { skipToken, useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import {
  getImageryFootprint,
  OAMImageryItem,
} from "@/features/try-fair/api/hot-imagery";

/** The outline of an image's imagery, and the map centre: undefined while it loads, then the outline's, else `fallbackCenter`. */
export const useImageryFootprint = (
  item: OAMImageryItem | null,
  fallbackCenter: [number, number] | undefined,
) => {
  const { data, error, isPending } = useQuery({
    queryKey: ["imagery-footprint", item?.collection, item?.id],
    queryFn: item
      ? ({ signal }) => getImageryFootprint(item, signal)
      : skipToken,
    staleTime: Infinity,
    retry: false,
  });
  useEffect(() => {
    if (error) console.warn("Couldn't outline the imagery", error);
  }, [error]);
  return {
    footprint: data ?? null,
    center: item && isPending ? undefined : (data?.center ?? fallbackCenter),
  };
};

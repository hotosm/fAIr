import bbox from "@turf/bbox";
import { useQuery } from "@tanstack/react-query";
import axios from "axios";
import {
  HOT_IMAGERY_COLLECTION_ID,
  HOT_IMAGERY_RASTER_API_URL,
  HOT_IMAGERY_STAC_API_URL,
} from "@/config";
import {
  getImageryItem,
  IMAGERY_COLLECTIONS,
  imageryItemKey,
  type OAMImageryItem,
  type StacImageryFeature,
  toImageryItem,
} from "@/features/try-fair/api/hot-imagery";

const ITEM_TILES =
  /imagery\.hotosm\.org\/raster\/collections\/([\w-]+)\/(?:items\/([\w-]+)\/|tiles\/[^?]*\?(?:.*&)?ids=([\w-]+)(?:&|$))/;
const MOSAIC_TILES = /imagery\.hotosm\.org\/raster\/searches\/(\w+)\//;
// Older tile links name the image file, which has another id than its catalog item.
const FILE_TILES = /([0-9a-f-]{24,36})(?:\/\{z\}|\.tif)/;
const MAX_IMAGES_IN_AREA = 500;

const search = async (
  query: { ids: string[] } | { bbox: number[] },
  limit: number,
  signal: AbortSignal,
): Promise<StacImageryFeature[]> => {
  const { data } = await axios.post<{ features: StacImageryFeature[] }>(
    `${HOT_IMAGERY_STAC_API_URL}/search`,
    { collections: Object.keys(IMAGERY_COLLECTIONS), limit, ...query },
    { signal },
  );
  return data.features;
};

const findImages = async (
  url: string,
  area: GeoJSON.Geometry | null,
  signal: AbortSignal,
): Promise<OAMImageryItem[]> => {
  const item = url.match(ITEM_TILES);
  if (item)
    return [
      await getImageryItem(
        imageryItemKey({ collection: item[1], id: item[2] ?? item[3] }),
        signal,
      ),
    ];
  const mosaic = url.match(MOSAIC_TILES);
  if (mosaic) {
    const { data } = await axios.get<{
      search: { search: { ids?: string[] } };
    }>(`${HOT_IMAGERY_RASTER_API_URL}/searches/${mosaic[1]}/info`, { signal });
    const ids = data.search.search.ids ?? [];
    if (ids.length === 0) return [];
    const images = await search({ ids }, ids.length, signal);
    return images.length === ids.length ? images.map(toImageryItem) : [];
  }
  const file = url.match(FILE_TILES);
  if (!file || !area) return [];
  const nearby = await search({ bbox: bbox(area) }, MAX_IMAGES_IN_AREA, signal);
  const matches = nearby.filter(({ assets }) =>
    assets.visual?.href.includes(`${file[1]}.tif`),
  );
  if (matches.length === 0 && nearby.length === MAX_IMAGES_IN_AREA)
    throw new Error(`Too many images in the area to find ${file[1]}`);
  return matches.map(toImageryItem);
};

const collectionLicense = async (
  collection: string,
  signal: AbortSignal,
): Promise<string | null> => {
  const { data } = await axios.get<{ license?: string }>(
    `${HOT_IMAGERY_STAC_API_URL}/collections/${collection}`,
    { signal },
  );
  return data.license ?? null;
};

/** The catalog images behind a tile link: one, all of a mosaic's, or none when the catalog doesn't hold it. */
export const getImageryItems = async (
  url: string,
  area: GeoJSON.Geometry | null,
  signal: AbortSignal,
): Promise<OAMImageryItem[]> =>
  Promise.all(
    (await findImages(url, area, signal)).map(async (image) =>
      // OpenAerialMap mixes licenses; the other collections have one for all their images.
      image.license || image.collection === HOT_IMAGERY_COLLECTION_ID
        ? image
        : {
            ...image,
            license: await collectionLicense(image.collection, signal),
          },
    ),
  );

export const useImageryItems = (
  url: string | undefined,
  area: GeoJSON.Geometry | null | undefined,
) =>
  useQuery({
    queryKey: ["imagery-items", url, area && bbox(area)],
    queryFn: ({ signal }) => getImageryItems(url!, area ?? null, signal),
    enabled: url !== undefined,
  });

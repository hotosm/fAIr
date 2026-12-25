import { useImageryItems } from "@/features/dataset-catalog/api/imagery-items";
import type { Fact } from "@/features/dataset-catalog/components/detail-parts";
import type { OAMImageryItem } from "@/features/try-fair/api/hot-imagery";
import type { CatalogEntry } from "@/features/dataset-catalog/types";
import { formatDay } from "@/features/dataset-catalog/utils/entries";
import {
  imageryDescription,
  imageryProviders,
  LOADING,
} from "@/features/dataset-catalog/utils/files-and-facts";
import {
  type ImageryLicenses,
  imageryLicenseLabel,
} from "@/features/dataset-catalog/utils/licenses";

export const LOADING_LICENSE = {
  label: "License",
  ...LOADING,
};

export const useEntryImagery = (entry: CatalogEntry | undefined) => {
  const latest = useImageryItems(entry?.imageryUrl, entry?.geometry);
  const before = useImageryItems(entry?.beforeImageryUrl, entry?.geometry);
  const images = [
    {
      name: "Before",
      url: entry?.beforeImageryUrl,
      items: before.data ?? [],
      isLoading: before.isLoading,
    },
    {
      name: entry?.beforeImageryUrl ? "After" : "Image",
      url: entry?.imageryUrl,
      items: latest.data ?? [],
      isLoading: latest.isLoading,
    },
  ].filter((image) => image.url !== undefined);
  const isLoading = latest.isLoading || before.isLoading;
  const stated = (url?: string) =>
    entry?.links?.find(({ href, license }) => href === url && license)?.license;
  const licenses: ImageryLicenses | null =
    latest.isError || before.isError
      ? null
      : images.flatMap(({ url, items }) =>
          items.length
            ? items.map(({ license }) => license ?? stated(url))
            : [stated(url)],
        );
  const facts: Fact[] = [
    ...images.map(({ name, url, items, isLoading }) => ({
      label: name,
      ...(isLoading ? LOADING : { value: imageryDescription(url!, items) }),
      copy: { text: url!, what: "imagery link" },
    })),
    isLoading
      ? LOADING_LICENSE
      : { label: "License", value: imageryLicenseLabel(licenses) },
  ];
  const dated = (name: string, items: OAMImageryItem[] = []) =>
    items.length === 1 && items[0].acquiredAt
      ? `${name}, ${formatDay(items[0].acquiredAt)}`
      : name;
  const swipeLabels: [string, string] = [
    dated("Before", before.data),
    dated("After", latest.data),
  ];
  const credits = images
    .filter(({ items }) => items.length > 0)
    .map(
      ({ name, items }) =>
        `${name === "Image" ? "Imagery" : `${name} image`}: ${imageryProviders(items)}, ${imageryLicenseLabel(items.map(({ license }) => license))}`,
    );
  return {
    facts,
    licenses,
    swipeLabels,
    credits,
    isLoading,
  };
};

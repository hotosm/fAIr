import type { DatasetStacItem } from "@/features/dataset-catalog/types";

const INSTALL = "# pip install 'fsspec[http]' geopandas pyarrow pystac";

/** COG assets carry the imagery itself; `imagery_<input>` when a dataset has several inputs. */
export const imageryCogKeys = (assets: DatasetStacItem["assets"]): string[] =>
  Object.keys(assets).filter(
    (key) => /^imagery(_|$)/.test(key) && !key.startsWith("imagery_pmtiles"),
  );

const variableName = (key: string) => key.replace(/\W/g, "_");

export const datasetSnippet = (
  stacUrl: string,
  assets: DatasetStacItem["assets"],
): string => {
  const cogs = imageryCogKeys(assets);
  const labels =
    'labels = geopandas.read_parquet(item.assets["labels_parquet"].href)';
  if (!cogs.length) {
    return `${INSTALL}
import geopandas, pystac

item = pystac.Item.from_file("${stacUrl}")
${labels}
imagery = [link.href for link in item.get_links("source")]  # TMS links`;
  }
  return `${INSTALL} rioxarray
import geopandas, pystac, rioxarray

item = pystac.Item.from_file("${stacUrl}")
${cogs
  .map(
    (key) =>
      `${variableName(key)} = rioxarray.open_rasterio(item.assets["${key}"].href)`,
  )
  .join("\n")}
${labels}`;
};

export const huggingFaceSnippet = (repoId: string): string =>
  `# pip install 'datasets[vision]'
from datasets import load_dataset

labels = load_dataset("${repoId}", "labels", split="train")
tiles = load_dataset("${repoId}", "tile_images", split="train")`;

export const predictionSnippet = (stacUrl: string): string => `${INSTALL}
import geopandas, pystac

item = pystac.Item.from_file("${stacUrl}")
features = geopandas.read_parquet(item.assets["features"].href)
imagery = [link.href for link in item.get_links("xyz")]  # TMS links`;

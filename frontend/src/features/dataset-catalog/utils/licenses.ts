import type { OAMImageryItem } from "@/features/try-fair/api/hot-imagery";
import type { BaseModelStacItem } from "@/features/try-fair/api/stac";

export const PUBLISH_LICENSES = [
  "CC-BY-4.0",
  "CC-BY-SA-4.0",
  "CC-BY-NC-4.0",
  "ODbL-1.0",
  "CC0-1.0",
];

export const OSM_LICENSE = "ODbL-1.0";

/** `CC-BY-NC-4.0` reads as `CC BY-NC 4.0`. */
export const licenseLabel = (license: string): string =>
  license.replace(/^CC-/, "CC ").replace(/-(?=\d+(\.\d+)*$)/, " ");

export const isNonCommercial = (license = ""): boolean =>
  /\bNC\b|non-?commercial/i.test(license);

/** STAC names a mix of licenses `other` and links each one. */
export const isModelNonCommercial = (model?: BaseModelStacItem): boolean =>
  isNonCommercial(model?.properties.license) ||
  (model?.links ?? []).some(
    ({ rel, href }) => rel === "license" && /\/by-nc/i.test(href),
  );

/** One entry per image; empty when the catalog has no license for it. */
export type ImageryLicenses = (OAMImageryItem["license"] | undefined)[];

/** Some image has no known license, so its owner states one before it goes public. */
export const isUnlicensed = (licenses: ImageryLicenses | null): boolean =>
  !licenses || licenses.some((license) => !license);

export const imageryLicenseLabel = (
  licenses: ImageryLicenses | null,
): string => {
  if (!licenses) return "Could not be loaded";
  const known = [...new Set(licenses.filter((license) => license != null))];
  return known.length === 0 || isUnlicensed(licenses)
    ? "Unknown"
    : known.map(licenseLabel).join(" and ");
};

export type Answer = {
  value: string;
  note?: string;
  info?: string;
  warn?: boolean;
};

const LOOKUP_FAILED = "Imagery license could not be loaded";

const ownLicense = (license?: string): Answer["value"] =>
  license ? licenseLabel(license) : "Not set";

/** The imagery is part of a dataset, so its license limits the whole dataset. */
export const datasetLicense = (
  license: string | undefined,
  imagery: ImageryLicenses | null,
): Answer => {
  const labels = ownLicense(license);
  if (!imagery) return { value: labels, note: LOOKUP_FAILED, warn: true };
  if (isUnlicensed(imagery))
    return {
      value: "Imagery license unknown",
      note: `Labels ${license ? labels : "not set"}`,
      warn: true,
    };
  const note = `Labels ${license ? labels : "not set"}, imagery ${imageryLicenseLabel(imagery)}`;
  return [license, ...imagery].some((each) => isNonCommercial(each ?? ""))
    ? { value: "Non-commercial", note, warn: true }
    : {
        value: labels,
        note: `Imagery ${imageryLicenseLabel(imagery)}`,
        warn: !license,
      };
};

/** A result holds no imagery, so only non-commercial sources are stated beside its license. */
export const predictionLicense = (
  license: string | undefined,
  imagery: ImageryLicenses | null,
  model?: BaseModelStacItem,
): Answer => {
  if (!imagery)
    return {
      value: ownLicense(license),
      note: isModelNonCommercial(model)
        ? `Non-commercial model. ${LOOKUP_FAILED}`
        : LOOKUP_FAILED,
      warn: true,
    };
  const sources = [
    imagery.some((each) => isNonCommercial(each ?? "")) && "imagery",
    isModelNonCommercial(model) && "model",
  ].filter(Boolean);
  return {
    value: ownLicense(license),
    note: sources.length
      ? `Non-commercial ${sources.join(" and ")}`
      : undefined,
    warn: !license || sources.length > 0 || isNonCommercial(license),
  };
};

import type { OAMImageryItem } from "@/features/try-fair/api/hot-imagery";
import type {
  BaseModelStacItem,
  StacProvider,
} from "@/features/try-fair/api/stac";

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

const NON_COMMERCIAL_LINK = /\/by-nc/i;

/** STAC names a mix of licenses `other` and links each one. */
export const isModelNonCommercial = (model?: BaseModelStacItem): boolean =>
  isNonCommercial(model?.properties.license) ||
  (model?.links ?? []).some(
    ({ rel, href }) => rel === "license" && NON_COMMERCIAL_LINK.test(href),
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

// https://interoperable-europe.ec.europa.eu/collection/eupl/solution/joinup-licensing-assistant/jla-find-and-compare-software-licenses
// It lacks CC-BY-NC-4.0 and public-domain; docs/architecture/decisions/frontend/architecture/adr-license-categories has their sources.
const LICENSE_TERMS: Record<string, { href?: string; conditions: string }> = {
  "CC0-1.0": {
    href: "https://creativecommons.org/publicdomain/zero/1.0/",
    conditions: "no conditions",
  },
  "public-domain": { conditions: "no conditions" },
  "CC-BY-4.0": {
    href: "https://creativecommons.org/licenses/by/4.0/",
    conditions: "credit",
  },
  "CC-BY-SA-4.0": {
    href: "https://creativecommons.org/licenses/by-sa/4.0/",
    conditions: "credit, share alike",
  },
  "CC-BY-NC-4.0": {
    href: "https://creativecommons.org/licenses/by-nc/4.0/",
    conditions: "credit, non-commercial",
  },
  "CC-BY-NC-SA-4.0": {
    href: "https://creativecommons.org/licenses/by-nc-sa/4.0/",
    conditions: "credit, share alike, non-commercial",
  },
  "ODbL-1.0": {
    href: "https://opendatacommons.org/licenses/odbl/1-0/",
    conditions: "credit, share alike",
  },
  MIT: { href: "https://opensource.org/license/mit", conditions: "credit" },
  "Apache-2.0": {
    href: "https://www.apache.org/licenses/LICENSE-2.0",
    conditions: "credit",
  },
  "AGPL-3.0-only": {
    href: "https://www.gnu.org/licenses/agpl-3.0.html",
    conditions: "credit, share alike",
  },
};

// Strictest first; a mix has the first category that any of its licenses has.
const CATEGORIES = [
  "Non-commercial",
  "Could not be loaded",
  "Unspecified",
  "Custom license",
  "Commercial use allowed",
] as const;

type License = {
  name: string;
  href?: string;
  conditions?: string;
  category: (typeof CATEGORIES)[number];
};

export type LicenseSource = { label: string; licenses: License[] };

export type Answer = {
  value: string;
  note?: string;
  info?: string;
  warn?: boolean;
  sources?: LicenseSource[];
};

const NOT_LOADED: License = {
  name: "Could not be loaded",
  category: "Could not be loaded",
};

const customLicense = (
  name = "Custom license",
  nonCommercial = false,
  href?: string,
): License => ({
  name,
  href,
  conditions: nonCommercial ? "non-commercial, own terms" : "own terms",
  category: nonCommercial ? "Non-commercial" : "Custom license",
});

const toLicense = (id?: string | null): License => {
  if (!id) return { name: "Unspecified", category: "Unspecified" };
  const terms = LICENSE_TERMS[id];
  if (!terms)
    return customLicense(
      id === "other" ? undefined : licenseLabel(id),
      isNonCommercial(id),
    );
  return {
    name: licenseLabel(id),
    ...terms,
    category: isNonCommercial(id) ? "Non-commercial" : "Commercial use allowed",
  };
};

const imageryLicenses = (imagery: ImageryLicenses | null): License[] =>
  imagery ? [...new Set(imagery)].map(toLicense) : [NOT_LOADED];

const modelLicenses = (model?: BaseModelStacItem): License[] => {
  if (!model) return [NOT_LOADED];
  const { license } = model.properties;
  const links = (model.links ?? []).filter(({ rel }) => rel === "license");
  if (license !== "other" || !links.length) return [toLicense(license)];
  return links.map(({ href, title }) => {
    const known = Object.keys(LICENSE_TERMS).find((id) => {
      const text = LICENSE_TERMS[id].href;
      return text && href.startsWith(text);
    });
    return known
      ? toLicense(known)
      : customLicense(title, NON_COMMERCIAL_LINK.test(href), href);
  });
};

export const licenseCredit = (
  label: string,
  license?: string,
  providers: StacProvider[] = [],
): string => {
  const licensors = providers
    .filter(({ roles }) => roles?.includes("licensor"))
    .map(({ name }) => name);
  const holder = licensors.length > 0 ? `© ${licensors.join(", ")}, ` : "";
  return `${label}: ${holder}${toLicense(license).name}`;
};

export const modelCredit = (model: BaseModelStacItem): string =>
  `Model: ${[model.properties.title, ...modelLicenses(model).map(({ name }) => name)].join(", ")}`;

const strictest = (sources: LicenseSource[]): Answer => {
  const all = sources.flatMap(({ licenses }) => licenses);
  const value = CATEGORIES.find((category) =>
    all.some((license) => license.category === category),
  )!;
  return { value, warn: value !== "Commercial use allowed", sources };
};

export const datasetLicense = (
  license: string | undefined,
  imagery: ImageryLicenses | null,
): Answer =>
  strictest([
    { label: "Labels", licenses: [toLicense(license)] },
    { label: "Imagery", licenses: imageryLicenses(imagery) },
  ]);

export const predictionLicense = (
  result: { license?: string } | undefined,
  imagery: ImageryLicenses | null,
  model?: BaseModelStacItem,
): Answer =>
  strictest([
    {
      label: "Result",
      licenses: [result ? toLicense(result.license) : NOT_LOADED],
    },
    { label: "Imagery", licenses: imageryLicenses(imagery) },
    { label: "Model", licenses: modelLicenses(model) },
  ]);

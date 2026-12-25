import { describe, expect, it } from "vitest";
import type { BaseModelStacItem } from "@/features/try-fair/api/stac";
import {
  datasetLicense,
  licenseLabel,
  predictionLicense,
} from "@/features/dataset-catalog/utils/licenses";

const model = (license: string, href = "") =>
  ({
    properties: { license },
    links: [{ rel: "license", href }],
  }) as unknown as BaseModelStacItem;

describe("licenses", () => {
  it.each([
    ["CC-BY-NC-4.0", "CC BY-NC 4.0"],
    ["ODbL-1.0", "ODbL 1.0"],
    ["MIT", "MIT"],
  ])("writes %s as %s", (license, label) => {
    expect(licenseLabel(license)).toBe(label);
  });

  it.each([
    ["ODbL-1.0", ["CC-BY-4.0"], "ODbL 1.0", "Imagery CC BY 4.0", false],
    [
      "ODbL-1.0",
      ["CC-BY-4.0", "CC-BY-NC-4.0"],
      "Non-commercial",
      "Labels ODbL 1.0, imagery CC BY 4.0 and CC BY-NC 4.0",
      true,
    ],
    [
      "ODbL-1.0",
      [undefined],
      "Imagery license unknown",
      "Labels ODbL 1.0",
      true,
    ],
    [undefined, ["CC-BY-4.0"], "Not set", "Imagery CC BY 4.0", true],
    ["ODbL-1.0", null, "ODbL 1.0", "Imagery license could not be loaded", true],
  ])(
    "states a dataset's %s license beside its imagery %j",
    (own, imagery, value, note, warn) => {
      expect(datasetLicense(own, imagery)).toEqual({ value, note, warn });
    },
  );

  it("warns when a prediction's sources are non-commercial", () => {
    const nonCommercial = model(
      "other",
      "https://creativecommons.org/licenses/by-nc-sa/4.0/legalcode",
    );
    expect(
      predictionLicense("CC-BY-4.0", ["CC-BY-NC-4.0"], nonCommercial),
    ).toEqual({
      value: "CC BY 4.0",
      note: "Non-commercial imagery and model",
      warn: true,
    });
    expect(
      predictionLicense("CC0-1.0", ["CC-BY-4.0"], model("Apache-2.0")),
    ).toEqual({ value: "CC0 1.0", note: undefined, warn: false });
    expect(predictionLicense("CC-BY-4.0", null, nonCommercial)).toEqual({
      value: "CC BY 4.0",
      note: "Non-commercial model. Imagery license could not be loaded",
      warn: true,
    });
  });
});

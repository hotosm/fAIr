import { describe, expect, it } from "vitest";
import type { BaseModelStacItem } from "@/features/try-fair/api/stac";
import {
  datasetLicense,
  licenseLabel,
  modelCredit,
  predictionLicense,
} from "@/features/dataset-catalog/utils/licenses";

const model = (license: string, ...hrefs: string[]) =>
  ({
    properties: { license },
    links: hrefs.map((href) => ({
      rel: "license",
      href,
      title: "DINOv3 License",
    })),
  }) as unknown as BaseModelStacItem;

describe("licenses", () => {
  it.each([
    ["CC-BY-NC-4.0", "CC BY-NC 4.0"],
    ["ODbL-1.0", "ODbL 1.0"],
    ["MIT", "MIT"],
  ])("writes %s as %s", (license, label) => {
    expect(licenseLabel(license)).toBe(label);
  });

  it("credits a model with its name and every license", () => {
    const damage = model(
      "other",
      "https://github.com/facebookresearch/dinov3/blob/main/LICENSE.md",
      "https://creativecommons.org/licenses/by-nc-sa/4.0/",
    );
    damage.properties.title = "Building damage";
    expect(modelCredit(damage)).toBe(
      "Model: Building damage, DINOv3 License, CC BY-NC-SA 4.0",
    );
  });

  it.each([
    ["ODbL-1.0", ["CC-BY-4.0"], "Commercial use allowed"],
    ["ODbL-1.0", ["CC-BY-4.0", "CC-BY-NC-4.0"], "Non-commercial"],
    ["ODbL-1.0", ["CC-BY-NC-3.0"], "Non-commercial"],
    ["CC-BY-NC-4.0", [undefined], "Non-commercial"],
    ["CC-BY-NC-4.0", null, "Non-commercial"],
    ["ODbL-1.0", [undefined, "other"], "Unspecified"],
    [undefined, ["CC-BY-4.0"], "Unspecified"],
    ["ODbL-1.0", ["other"], "Custom license"],
    ["ODbL-1.0", null, "Could not be loaded"],
  ])(
    "puts a dataset with %s labels and %j imagery under %s",
    (labels, imagery, category) => {
      expect(datasetLicense(labels, imagery).value).toBe(category);
    },
  );

  it("warns unless commercial use is allowed", () => {
    expect(datasetLicense("ODbL-1.0", ["CC-BY-4.0"]).warn).toBe(false);
    expect(datasetLicense("ODbL-1.0", ["CC-BY-NC-4.0"]).warn).toBe(true);
    expect(datasetLicense("ODbL-1.0", ["other"]).warn).toBe(true);
  });

  it("lists each license once, with its conditions", () => {
    const { sources } = datasetLicense("ODbL-1.0", [
      "CC-BY-NC-4.0",
      "CC-BY-NC-4.0",
    ]);
    expect(
      sources!.map(({ label, licenses }) => [
        label,
        ...licenses.map(({ name, conditions }) => `${name}: ${conditions}`),
      ]),
    ).toEqual([
      ["Labels", "ODbL 1.0: credit, share alike"],
      ["Imagery", "CC BY-NC 4.0: credit, non-commercial"],
    ]);
  });

  const dinov3 =
    "https://github.com/facebookresearch/dinov3/blob/main/LICENSE.md";
  const byNcSa = "https://creativecommons.org/licenses/by-nc-sa/4.0/legalcode";
  it.each([
    [model("Apache-2.0"), "Commercial use allowed", ["Apache 2.0"]],
    [model("other", dinov3), "Custom license", ["DINOv3 License"]],
    [
      model("other", dinov3, byNcSa),
      "Non-commercial",
      ["DINOv3 License", "CC BY-NC-SA 4.0"],
    ],
    [
      model("other", "http://creativecommons.org/licenses/by-nc-nd/4.0/"),
      "Non-commercial",
      ["DINOv3 License"],
    ],
    [model("other"), "Custom license", ["Custom license"]],
    [undefined, "Could not be loaded", ["Could not be loaded"]],
  ])("counts the licenses of a prediction's model", (used, category, names) => {
    const { value, sources } = predictionLicense(
      { license: "CC-BY-4.0" },
      ["CC-BY-4.0"],
      used,
    );
    expect(value).toBe(category);
    expect(sources![2].licenses.map(({ name }) => name)).toEqual(names);
  });

  it.each([
    [undefined, ["CC-BY-4.0"]],
    [{ license: "CC-BY-4.0" }, null],
  ])(
    "says when a prediction's license %j or imagery %j failed",
    (item, imagery) => {
      expect(predictionLicense(item, imagery, model("MIT")).value).toBe(
        "Could not be loaded",
      );
    },
  );
});

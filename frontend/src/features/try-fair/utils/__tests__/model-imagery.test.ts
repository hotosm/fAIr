import { describe, expect, it } from "vitest";
import type {
  BaseModelStacItem,
  ModelInput,
} from "@/features/try-fair/api/stac";
import {
  getModelImagery,
  getSecondaryImagery,
} from "@/features/try-fair/utils/common";

const SAMPLE = "https://sample.example/{z}/{x}/{y}";
const SAMPLE_PRE = "https://sample-pre.example/{z}/{x}/{y}";
const POST = "https://post.example/{z}/{x}/{y}";
const PRE = "https://pre.example/{z}/{x}/{y}";

const POST_INPUT: ModelInput = {
  name: "post",
  description: "Imagery after the event",
};
const OPTIONAL_PRE: ModelInput = {
  name: "pre",
  description: "Imagery before the event",
  "fair:optional": true,
};
const REQUIRED_PRE: ModelInput = {
  name: "pre",
  description: "Imagery before the event",
};

const model = (inputs: ModelInput[], preImageryUrl?: string) =>
  ({
    id: "dinov3-damage",
    properties: {
      "mlm:input": inputs,
      "fair:preview": {
        imagery: { url: SAMPLE },
        pre_imagery: preImageryUrl ? { url: preImageryUrl } : undefined,
      },
    },
  }) as unknown as BaseModelStacItem;

describe("getModelImagery()", () => {
  it("keys the chosen imagery by a single-input model's input name", () => {
    expect(getModelImagery(model([{ name: "image" }]), POST)).toEqual({
      image: POST,
    });
  });

  it("sends the preview's pre-event imagery with the sample imagery", () => {
    expect(
      getModelImagery(model([POST_INPUT, OPTIONAL_PRE], SAMPLE_PRE), SAMPLE),
    ).toEqual({ post: SAMPLE, pre: SAMPLE_PRE });
  });

  it("sends the imagery chosen for an input over the preview's", () => {
    expect(
      getModelImagery(model([POST_INPUT, OPTIONAL_PRE], SAMPLE_PRE), SAMPLE, {
        pre: PRE,
      }),
    ).toEqual({ post: SAMPLE, pre: PRE });
  });

  it("leaves out an optional input without imagery when the first input's imagery isn't the sample", () => {
    expect(
      getModelImagery(model([POST_INPUT, OPTIONAL_PRE], SAMPLE_PRE), POST),
    ).toEqual({ post: POST });
  });

  it("refuses a request without imagery for the first input", () => {
    expect(() =>
      getModelImagery(model([POST_INPUT, OPTIONAL_PRE]), ""),
    ).toThrow("Choose imagery for: Imagery after the event.");
  });

  it("refuses a required input without imagery, naming it by description", () => {
    expect(() =>
      getModelImagery(model([POST_INPUT, REQUIRED_PRE], SAMPLE_PRE), POST),
    ).toThrow("Choose imagery for: Imagery before the event.");
  });
});

describe("getSecondaryImagery()", () => {
  it("ignores imagery chosen for the first input or an unknown one", () => {
    expect(
      getSecondaryImagery(model([POST_INPUT, OPTIONAL_PRE]), POST, {
        post: PRE,
        dem: PRE,
      }),
    ).toEqual([]);
  });
});

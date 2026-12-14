import { describe, expect, it } from "vitest";
import {
  getInferenceParams,
  type BaseModelStacItem,
} from "@/features/try-fair/api/stac";

const localModel = {
  properties: {
    "mlm:hyperparameters": {
      "inference.confidence_threshold": 0.42,
      "training.epochs": 10,
    },
    "fair:hyperparameters_spec": [
      {
        key: "confidence_threshold",
        type: "float",
        default: 0.68,
        min: 0,
        max: 1,
      },
    ],
  },
} as unknown as BaseModelStacItem;

describe("getInferenceParams", () => {
  it("defaults to the model's own tuned value, keeping the spec's range", () => {
    const [param] = getInferenceParams(localModel);

    expect(param.key).toBe("confidence_threshold");
    expect(param.spec.default).toBe(0.42);
    expect(param.spec.min).toBe(0);
    expect(param.spec.max).toBe(1);
  });
});

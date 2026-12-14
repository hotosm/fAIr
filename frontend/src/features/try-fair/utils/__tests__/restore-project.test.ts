import { describe, expect, it } from "vitest";
import type { SavedUserState } from "@/features/try-fair/api/user-state";
import { getProjectSearchParams } from "@/features/try-fair/utils/restore-project";

const PRE = "https://pre.example/{z}/{x}/{y}";

const project = (urlParams: Record<string, unknown>) =>
  ({
    state: {
      model: { id: "dinov3-damage" },
      imagery: { url: "https://post.example/{z}/{x}/{y}" },
      zoom: 19,
      params: {},
      url_params: urlParams,
    },
  }) as unknown as SavedUserState;

describe("getProjectSearchParams()", () => {
  it("restores input imagery as JSON", () => {
    const search = getProjectSearchParams(
      project({ inputImagery: { pre: PRE } }),
    );
    expect(JSON.parse(search.get("inputImagery") ?? "null")).toEqual({
      pre: PRE,
    });
  });

  it("leaves input imagery out of projects saved without it", () => {
    expect(getProjectSearchParams(project({})).has("inputImagery")).toBe(false);
  });
});

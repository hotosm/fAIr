import { describe, expect, it } from "vitest";
import type { SavedUserState } from "@/features/try-fair/api/user-state";
import { getProjectSearchParams } from "@/features/try-fair/utils/restore-project";

const PRE = "https://pre.example/{z}/{x}/{y}";

const project = (urlParams: Record<string, unknown>, zoom = 19) =>
  ({
    state: {
      model: { id: "dinov3-damage" },
      imagery: { url: "https://post.example/{z}/{x}/{y}" },
      zoom,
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

  it.each([
    [20, "high"],
    [17, "17"],
  ])(
    "restores a project saved at zoom %s as resolution %s",
    (zoom, expected) => {
      const search = getProjectSearchParams(
        project({ resolution: "low" }, zoom),
      );
      expect(search.get("resolution")).toBe(expected);
    },
  );

  it("leaves input imagery out of projects saved without it", () => {
    expect(getProjectSearchParams(project({})).has("inputImagery")).toBe(false);
  });
});

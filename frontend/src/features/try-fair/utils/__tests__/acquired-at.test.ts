import { describe, expect, it } from "vitest";
import { HOT_IMAGERY_COLLECTION_ID } from "@/config";
import { formatAcquiredAt } from "@/features/try-fair/utils/common";

const maxar = (acquiredAt: string | null) =>
  formatAcquiredAt({ acquiredAt, collection: "maxar-opendata" });

describe("formatAcquiredAt", () => {
  it("shows the UTC time of a satellite scene, so scenes seconds apart differ", () => {
    expect(maxar("2025-11-02T15:46:40Z")).toBe("2025-11-02 15:46:40 UTC");
    expect(maxar("2025-11-02T17:46:51+02:00")).toBe("2025-11-02 15:46:51 UTC");
  });

  it("shows the date alone for OpenAerialMap, where a time range can stand in for the capture time", () => {
    expect(
      formatAcquiredAt({
        acquiredAt: "2024-06-15T13:00:00Z",
        collection: HOT_IMAGERY_COLLECTION_ID,
      }),
    ).toBe("2024-06-15");
  });

  it("shows the date alone for a date-only value", () => {
    expect(maxar("2024-06-15T00:00:00Z")).toBe("2024-06-15");
    expect(maxar("2026-09-18")).toBe("2026-09-18");
  });

  it("says when the date is missing", () => {
    expect(maxar(null)).toBe("Unknown date");
  });

  it("returns an unreadable value as it is", () => {
    expect(maxar("not a date")).toBe("not a date");
  });
});

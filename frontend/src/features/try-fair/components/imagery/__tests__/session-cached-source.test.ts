import { describe, expect, it, vi } from "vitest";
import { EtagMismatch, type RangeResponse, type Source } from "pmtiles";
import { SessionCachedSource } from "@/features/try-fair/components/imagery/imagery-modal-map.layers";

const archive = (getBytes: Source["getBytes"]): Source => ({
  getKey: () => "https://example.org/coverage.pmtiles",
  getBytes,
});

const bytes = (): Promise<RangeResponse> =>
  Promise.resolve({ data: new ArrayBuffer(4), etag: "v1" });

describe("SessionCachedSource", () => {
  it("reads a byte range from the network once per session", async () => {
    const getBytes = vi.fn(bytes);
    const source = new SessionCachedSource(archive(getBytes));

    const first = await source.getBytes(0, 16384);
    const again = await source.getBytes(0, 16384);
    await source.getBytes(16384, 512);

    expect(again).toBe(first);
    expect(getBytes).toHaveBeenCalledTimes(2);
  });

  it("reads a range again after it failed", async () => {
    const getBytes = vi
      .fn<Source["getBytes"]>()
      .mockRejectedValueOnce(new Error("network down"))
      .mockImplementation(bytes);
    const source = new SessionCachedSource(archive(getBytes));

    await expect(source.getBytes(0, 16384)).rejects.toThrow("network down");
    await expect(source.getBytes(0, 16384)).resolves.toMatchObject({
      etag: "v1",
    });
    expect(getBytes).toHaveBeenCalledTimes(2);
  });

  it("reads the header again after the file was re-uploaded", async () => {
    const getBytes = vi
      .fn<Source["getBytes"]>()
      .mockImplementationOnce(bytes)
      .mockRejectedValueOnce(new EtagMismatch("re-uploaded"))
      .mockImplementation(bytes);
    const source = new SessionCachedSource(archive(getBytes));

    await source.getBytes(0, 16384);
    await expect(source.getBytes(16384, 512, undefined, "v1")).rejects.toThrow(
      EtagMismatch,
    );
    await source.getBytes(0, 16384);

    expect(getBytes).toHaveBeenCalledTimes(3);
  });

  it("keeps a shared read going when the tile that asked first is cancelled", async () => {
    const getBytes = vi.fn(bytes);
    const source = new SessionCachedSource(archive(getBytes));
    const cancelled = new AbortController();
    cancelled.abort();

    await source.getBytes(0, 16384, cancelled.signal, "v1");

    expect(getBytes).toHaveBeenCalledWith(0, 16384, undefined, "v1");
  });
});

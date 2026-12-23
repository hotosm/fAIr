import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import { PropsWithChildren } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  getImageryFootprint,
  OAMImageryItem,
} from "@/features/try-fair/api/hot-imagery";
import { useImageryFootprint } from "@/features/try-fair/hooks/use-imagery-footprint";

vi.mock("@/features/try-fair/api/hot-imagery", () => ({
  getImageryFootprint: vi.fn(),
}));

const item = {
  id: "banepa",
  collection: "openaerialmap",
  bbox: [0, 0, 1, 1],
} as OAMImageryItem;

const wrapper = () => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return ({ children }: PropsWithChildren) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
};

describe("useImageryFootprint", () => {
  afterEach(() => vi.restoreAllMocks());
  const bboxCenter: [number, number] = [0.5, 0.5];

  it("holds the centre while the outline loads, then centres on the outline", async () => {
    const footprint = {
      geometry: { type: "MultiPolygon" as const, coordinates: [] },
      center: [0.2, 0.8] as [number, number],
    };
    vi.mocked(getImageryFootprint).mockResolvedValue(footprint);
    const { result } = renderHook(() => useImageryFootprint(item, bboxCenter), {
      wrapper: wrapper(),
    });
    expect(result.current).toEqual({ footprint: null, center: undefined });
    await waitFor(() =>
      expect(result.current).toEqual({ footprint, center: [0.2, 0.8] }),
    );
  });

  it("falls back to the bbox centre and logs when tracing fails", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const error = new Error("render failed");
    vi.mocked(getImageryFootprint).mockRejectedValue(error);
    const { result } = renderHook(() => useImageryFootprint(item, bboxCenter), {
      wrapper: wrapper(),
    });
    await waitFor(() =>
      expect(result.current).toEqual({ footprint: null, center: bboxCenter }),
    );
    expect(warn).toHaveBeenCalledWith("Couldn't outline the imagery", error);
  });

  it("uses the bbox centre straight away without an image", () => {
    const { result } = renderHook(() => useImageryFootprint(null, bboxCenter), {
      wrapper: wrapper(),
    });
    expect(result.current).toEqual({ footprint: null, center: bboxCenter });
  });
});

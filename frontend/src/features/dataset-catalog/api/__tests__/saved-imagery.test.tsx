import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { expect, it, vi } from "vitest";
import { useSavedImagery } from "@/features/dataset-catalog/api/catalog";
import type { CatalogEntry } from "@/features/dataset-catalog/types";

const minZooms = vi.hoisted(
  (): Record<string, number> => ({
    "https://files.example/wide": 10,
    "https://files.example/single": 19,
  }),
);
vi.mock("pmtiles", async (original) => ({
  ...(await original<typeof import("pmtiles")>()),
  PMTiles: class {
    constructor(private url: string) {}
    getHeader = async () => {
      if (!(this.url in minZooms)) throw new Error("unreadable");
      return { minZoom: minZooms[this.url], maxZoom: 19 };
    };
  },
}));

const load = async (savedImagery: CatalogEntry["savedImagery"]) => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const { result } = renderHook(
    () => useSavedImagery({ savedImagery } as CatalogEntry),
    {
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    },
  );
  await waitFor(() => expect(result.current.isFetched).toBe(true));
  return result.current.data;
};
const WIDE = "pmtiles://https://files.example/wide";
const SINGLE = "pmtiles://https://files.example/single";

it("uses copies that have lower zooms", async () => {
  const copies = { imageryUrl: WIDE, beforeImageryUrl: undefined };
  expect(await load(copies)).toEqual(copies);
});

it("skips both copies when one has a single zoom", async () => {
  expect(await load({ imageryUrl: WIDE, beforeImageryUrl: SINGLE })).toBeNull();
});

it("gives no copies when one can't be read, so the page keeps its link", async () => {
  expect(
    await load({ imageryUrl: "pmtiles://https://files.example/missing" }),
  ).toBeUndefined();
});

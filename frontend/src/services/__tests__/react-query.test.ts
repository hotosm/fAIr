import { describe, expect, it } from "vitest";
import { AxiosError, AxiosHeaders } from "axios";
import { queryConfig } from "@/services/react-query";

const withStatus = (status: number) =>
  new AxiosError("failed", undefined, undefined, undefined, {
    status,
    statusText: "",
    data: {},
    headers: {},
    config: { headers: new AxiosHeaders() },
  });

describe("query retry", () => {
  const retry = queryConfig.queries.retry;

  it("retries a server or network failure once", () => {
    expect(retry(0, withStatus(503))).toBe(true);
    expect(retry(0, new AxiosError("Network Error", "ERR_NETWORK"))).toBe(true);
    expect(retry(1, withStatus(503))).toBe(false);
  });

  it("does not retry throttling or a client error", () => {
    expect(retry(0, withStatus(429))).toBe(false);
    expect(retry(0, withStatus(404))).toBe(false);
  });
});

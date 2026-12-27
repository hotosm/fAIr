import { act, cleanup, renderHook } from "@testing-library/react";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
  type MockInstance,
} from "vitest";
import { AuthProvider, useAuth } from "../auth-provider";
import { apiClient } from "@/services/api-client";
import { authService } from "@/services";
import { showErrorToast } from "@/utils";
import { AxiosError, AxiosHeaders } from "axios";

const config = vi.hoisted(() => ({ AUTH_PROVIDER: "hanko" }));
const session = vi.hoisted(() => new Map<string, string>());
vi.mock("@/config", () => ({
  get AUTH_PROVIDER() {
    return config.AUTH_PROVIDER;
  },
  FAIR_DEV_TOKEN: "dev-token",
  BASE_API_URL: "https://example.com/api/v1/",
  HANKO_URL: "https://login.example.com",
  HOT_FAIR_LOCAL_STORAGE_ACCESS_TOKEN_KEY: "access-token",
  HOT_FAIR_LOGIN_SUCCESSFUL_SESSION_KEY: "login-success",
  HOT_FAIR_ONBOARDING_REDIRECT_SESSION_KEY: "onboarding-redirect",
  HOT_FAIR_SESSION_REDIRECT_KEY: "redirect",
  IS_DEV: false,
}));
vi.mock("@/constants", () => ({
  APPLICATION_ROUTES: { TRY_FAIR: "/try-fair", HOMEPAGE: "/" },
  TOAST_NOTIFICATIONS: {
    sessionExpired: "Your session expired. Log in again.",
  },
}));
vi.mock("@/services/api-client", () => ({
  apiClient: { defaults: { headers: { common: {} } } },
}));
vi.mock("@/services", () => ({ authService: {} }));
vi.mock("@/utils", () => ({
  BUSY_ERROR_MESSAGE: "Too many requests. Try again later.",
  showErrorToast: vi.fn(),
  showSuccessToast: vi.fn(),
}));
vi.mock("@/hooks/use-storage", () => ({
  useLocalStorage: () => ({
    getValue: () => undefined,
    setValue: vi.fn(),
    removeValue: vi.fn(),
  }),
  useSessionStorage: () => ({
    getSessionValue: (key: string) => session.get(key),
    removeSessionValue: (key: string) => session.delete(key),
    setSessionValue: (key: string, value: string) => session.set(key, value),
  }),
}));

const fetchMock = vi.fn<typeof fetch>();
const profileResponse = () =>
  new Response(
    JSON.stringify({ osm_id: 1, username: "mapper", img_url: "avatar.png" }),
  );

async function mountProvider() {
  const hook = renderHook(() => useAuth(), { wrapper: AuthProvider });
  await act(async () => {});
  return hook;
}

async function advance(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-09-30T12:00:00Z"));
  vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
  fetchMock.mockReset();
  fetchMock.mockImplementation(async () => profileResponse());
  vi.stubGlobal("fetch", fetchMock);
  localStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
  session.clear();
  window.history.replaceState(null, "", "/");
  config.AUTH_PROVIDER = "hanko";
});

describe("AuthProvider profile polling", () => {
  it("checks the initial session once without polling signed-out users", async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 403 }));
    const { result } = await mountProvider();
    expect(result.current.isAuthenticated).toBe(false);
    await advance(10 * 60_000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it.each([401, 403])(
    "stops on %s and resumes after a successful login",
    async (status) => {
      const { result } = await mountProvider();
      expect(result.current.isAuthenticated).toBe(true);
      await advance(59_999);
      expect(fetchMock).toHaveBeenCalledTimes(1);

      fetchMock.mockResolvedValueOnce(new Response(null, { status }));
      await advance(1);
      expect(result.current.isAuthenticated).toBe(false);
      await advance(10 * 60_000);
      expect(fetchMock).toHaveBeenCalledTimes(2);

      await act(async () => {
        document.dispatchEvent(new CustomEvent("hanko-login"));
      });
      expect(result.current.isAuthenticated).toBe(true);
      expect(fetchMock).toHaveBeenCalledTimes(3);
      await advance(60_000);
      expect(fetchMock).toHaveBeenCalledTimes(4);
    },
  );

  it("skips refreshes in a hidden tab", async () => {
    await mountProvider();
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    await advance(3 * 60_000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
    await advance(60_000);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it.each(["seconds", "date"])(
    "honors Retry-After in %s without signing out",
    async (format) => {
      const { result } = await mountProvider();
      const retryAfter =
        format === "seconds"
          ? "600"
          : new Date(Date.now() + 11 * 60_000).toUTCString();
      fetchMock.mockResolvedValueOnce(
        new Response(null, {
          status: 429,
          headers: { "Retry-After": retryAfter },
        }),
      );
      await advance(60_000);
      expect(result.current.isAuthenticated).toBe(true);
      await advance(10 * 60_000 - 1);
      expect(fetchMock).toHaveBeenCalledTimes(2);
      await advance(1);
      expect(fetchMock).toHaveBeenCalledTimes(3);
    },
  );

  it("backs off on network errors and resets the delay after recovery", async () => {
    const { result } = await mountProvider();
    fetchMock.mockRejectedValueOnce(new TypeError("Network error"));
    await advance(60_000);
    expect(result.current.isAuthenticated).toBe(true);
    await advance(2 * 60_000 - 1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await advance(1);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    await advance(60_000);
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it("waits for slow requests to finish before scheduling another", async () => {
    await mountProvider();
    let resolveRequest!: (response: Response) => void;
    fetchMock.mockReturnValueOnce(
      new Promise<Response>((resolve) => {
        resolveRequest = resolve;
      }),
    );
    await advance(5 * 60_000);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await act(async () => resolveRequest(profileResponse()));
    await advance(60_000);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it.each(["logout", "unmount"])(
    "cancels a pending refresh on %s",
    async (action) => {
      const { result, unmount } = await mountProvider();
      let resolveRequest!: (response: Response) => void;
      fetchMock.mockReturnValueOnce(
        new Promise<Response>((resolve) => {
          resolveRequest = resolve;
        }),
      );
      await advance(60_000);
      const signal = fetchMock.mock.calls[1][1]?.signal;
      expect(signal?.aborted).toBe(false);

      act(() => {
        if (action === "logout") {
          document.dispatchEvent(new Event("logout"));
        } else {
          unmount();
        }
      });
      expect(signal?.aborted).toBe(true);
      await act(async () => resolveRequest(profileResponse()));
      if (action === "logout")
        expect(result.current.isAuthenticated).toBe(false);
      await advance(10 * 60_000);
      expect(fetchMock).toHaveBeenCalledTimes(2);
    },
  );
});

describe("initial session loading", () => {
  it.each([200, 403])(
    "waits for the profile response before deciding authentication (%s)",
    async (status) => {
      let resolveProfile!: (response: Response) => void;
      fetchMock.mockReturnValue(
        new Promise<Response>((resolve) => {
          resolveProfile = resolve;
        }),
      );
      const { result } = await mountProvider();
      expect(result.current.isAuthLoading).toBe(true);
      expect(result.current.isAuthenticated).toBe(false);
      await act(async () => {
        resolveProfile(
          status === 200 ? profileResponse() : new Response(null, { status }),
        );
      });
      expect(result.current.isAuthLoading).toBe(false);
      expect(result.current.isAuthenticated).toBe(status === 200);
    },
  );

  it("says the user is rate limited when the profile check gets a 429", async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 429 }));
    await mountProvider();
    expect(showErrorToast).toHaveBeenCalledWith(
      "Too many requests. Try again later.",
    );
  });

  it("stays quiet when the profile check says signed out", async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 403 }));
    await mountProvider();
    expect(showErrorToast).not.toHaveBeenCalled();
  });

  it("finishes the loading state when the profile request fails", async () => {
    fetchMock.mockRejectedValue(new TypeError("Network error"));
    const { result } = await mountProvider();
    expect(result.current.isAuthLoading).toBe(false);
    expect(result.current.isAuthenticated).toBe(false);
  });
});

describe("dev token", () => {
  it.each([
    ["dev", "dev-token"],
    ["legacy", ""],
  ])(
    "with AUTH_PROVIDER=%s signs requests with %s",
    async (provider, token) => {
      config.AUTH_PROVIDER = provider;
      await mountProvider();
      expect(apiClient.defaults.headers.common["Authorization"]).toBe(
        token ? `Bearer ${token}` : null,
      );
    },
  );
});

const unauthorized = () =>
  new AxiosError("Unauthorized", "ERR_BAD_REQUEST", undefined, undefined, {
    status: 401,
    statusText: "Unauthorized",
    data: {},
    headers: {},
    config: { headers: new AxiosHeaders() },
  });

describe("token sign-in messages", () => {
  let getUser: MockInstance<() => Promise<unknown>>;
  beforeEach(() => {
    config.AUTH_PROVIDER = "dev";
    Object.assign(authService, { getUser: () => undefined });
    getUser = vi.spyOn(authService, "getUser");
    vi.mocked(showErrorToast).mockClear();
  });

  it("says the session expired when the profile request is refused", async () => {
    getUser.mockRejectedValue(unauthorized());
    await mountProvider();
    expect(showErrorToast).toHaveBeenCalledTimes(1);
    expect(showErrorToast).toHaveBeenCalledWith(
      expect.anything(),
      "Your session expired. Log in again.",
    );
  });

  it("signs out and says so once when the session expires in the background", async () => {
    getUser.mockResolvedValue({ osm_id: 1, username: "mapper" });
    const { result } = await mountProvider();
    expect(result.current.isAuthenticated).toBe(true);
    getUser.mockRejectedValue(unauthorized());
    await advance(60_000);
    expect(result.current.isAuthenticated).toBe(false);
    expect(showErrorToast).toHaveBeenCalledExactlyOnceWith(
      expect.anything(),
      "Your session expired. Log in again.",
    );
    await advance(10 * 60_000);
    expect(getUser).toHaveBeenCalledTimes(2);
  });

  it("stays quiet when a background session check fails", async () => {
    getUser.mockResolvedValue({ osm_id: 1, username: "mapper" });
    const { result } = await mountProvider();
    getUser.mockRejectedValue(new AxiosError("Network Error", "ERR_NETWORK"));
    await advance(60_000);
    expect(getUser).toHaveBeenCalledTimes(2);
    expect(result.current.isAuthenticated).toBe(true);
    expect(showErrorToast).not.toHaveBeenCalled();
  });
});

describe("return after sign-in", () => {
  it("sends a user who lands on another page back to where they signed in", async () => {
    const replace = vi.fn();
    vi.stubGlobal("location", {
      origin: "https://fair.example.org",
      pathname: "/",
      search: "",
      replace,
    });
    session.set("redirect", "/try-fair?model=trees&area=1,2");
    await mountProvider();
    expect(replace).toHaveBeenCalledWith(
      "https://fair.example.org/try-fair?model=trees&area=1,2",
    );
    expect(session.get("redirect")).toBeUndefined();
    expect(session.get("login-success")).toBe("success");
  });

  it("stays put when sign-in already returned the user to that page", async () => {
    window.history.replaceState(null, "", "/try-fair?model=trees&area=1,2");
    session.set("redirect", "/try-fair?model=trees&area=1,2");
    await mountProvider();
    expect(session.get("redirect")).toBeUndefined();
    expect(session.get("login-success")).toBeUndefined();
  });
});

describe("first sign-in onboarding", () => {
  const signedInWithoutAccount = (status: object) =>
    fetchMock.mockImplementation(async (url) =>
      String(url).endsWith("auth/status/")
        ? new Response(JSON.stringify(status))
        : new Response(null, { status: 401 }),
    );

  const stubLocation = () => {
    const assign = vi.fn();
    vi.stubGlobal("location", {
      origin: "https://fair.example.org",
      pathname: "/",
      search: "",
      assign,
    });
    return assign;
  };

  it("sends a signed-in user without a fAIr account to onboarding", async () => {
    const assign = stubLocation();
    signedInWithoutAccount({
      needs_onboarding: true,
      hanko_authenticated: true,
    });
    const { result } = await mountProvider();
    expect(assign).toHaveBeenCalledWith(
      "https://login.example.com/app?onboarding=fair&return_to=https%3A%2F%2Ffair.example.org&callback=https%3A%2F%2Fexample.com%2Fapi%2Fv1%2Fauth%2Fonboarding%2F",
    );
    expect(result.current.isAuthenticated).toBe(false);
    expect(session.get("onboarding-redirect")).toBe("sent");
  });

  it("sends them to onboarding only once per tab", async () => {
    const assign = stubLocation();
    signedInWithoutAccount({
      needs_onboarding: true,
      hanko_authenticated: true,
    });
    session.set("onboarding-redirect", "sent");
    await mountProvider();
    expect(assign).not.toHaveBeenCalled();
  });

  it("allows onboarding again in this tab once a user has signed in", async () => {
    session.set("onboarding-redirect", "sent");
    await mountProvider();
    expect(session.get("onboarding-redirect")).toBeUndefined();
  });

  it("leaves a visitor without a session signed out", async () => {
    const assign = stubLocation();
    signedInWithoutAccount({
      authenticated: false,
      hanko_authenticated: false,
    });
    await mountProvider();
    expect(assign).not.toHaveBeenCalled();
  });
});

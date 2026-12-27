import { isAxiosError } from "axios";
import React, { createContext, useContext, useEffect, useState } from "react";
import { apiClient } from "@/services/api-client";
import { authService } from "@/services";
import {
  AUTH_PROVIDER,
  BASE_API_URL,
  FAIR_DEV_TOKEN,
  HANKO_URL,
  HOT_FAIR_LOCAL_STORAGE_ACCESS_TOKEN_KEY,
  HOT_FAIR_LOGIN_SUCCESSFUL_SESSION_KEY,
  HOT_FAIR_ONBOARDING_REDIRECT_SESSION_KEY,
  HOT_FAIR_SESSION_REDIRECT_KEY,
  IS_DEV,
} from "@/config";
import { BUSY_ERROR_MESSAGE, showErrorToast, showSuccessToast } from "@/utils";
import { TUser } from "@/types/api";
import { useLocalStorage, useSessionStorage } from "@/hooks/use-storage";
import { APPLICATION_ROUTES, TOAST_NOTIFICATIONS } from "@/constants";

type TAuthContext = {
  token: string;
  user: TUser;
  authenticateUser: (state: string, code: string) => Promise<void>;
  logout: () => void;
  isAuthenticated: boolean;
  isAuthLoading: boolean;
  setUser: (user: TUser) => void;
};

const AuthContext = createContext<TAuthContext>({
  token: "",
  user: {} as TUser,
  authenticateUser: async () => Promise.resolve(),
  logout: () => {},
  isAuthenticated: false,
  isAuthLoading: true,
  setUser: () => {},
});

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
};

type AuthProviderProps = {
  children: React.ReactNode;
};

export const AuthProvider: React.FC<AuthProviderProps> = ({ children }) => {
  const { getValue, setValue, removeValue } = useLocalStorage();
  const { getSessionValue, removeSessionValue, setSessionValue } =
    useSessionStorage();

  const [token, setToken] = useState<string | undefined>(
    AUTH_PROVIDER === "hanko" && !IS_DEV
      ? "hanko-cookie-auth"
      : (getValue(HOT_FAIR_LOCAL_STORAGE_ACCESS_TOKEN_KEY) ??
          (AUTH_PROVIDER === "dev" ? FAIR_DEV_TOKEN : undefined)),
  );

  const [user, setUser] = useState<TUser | undefined>(undefined);
  const [isAuthLoading, setIsAuthLoading] = useState(true);

  const isAuthenticated =
    AUTH_PROVIDER === "hanko"
      ? user !== undefined
      : user !== undefined && token !== undefined;

  /**
   * Set token globally to eliminate the need to rewrite it.
   * For Hanko, we use withCredentials instead of header token.
   */

  if (AUTH_PROVIDER === "hanko" && !IS_DEV) {
    apiClient.defaults.withCredentials = true;
  } else {
    apiClient.defaults.headers.common["Authorization"] = token
      ? `Bearer ${token}`
      : null;
  }

  const handleRedirection = () => {
    const redirectTo = getSessionValue(HOT_FAIR_SESSION_REDIRECT_KEY);
    if (!redirectTo) return;
    removeSessionValue(HOT_FAIR_SESSION_REDIRECT_KEY);
    if (redirectTo === window.location.pathname + window.location.search)
      return;
    setSessionValue(HOT_FAIR_LOGIN_SUCCESSFUL_SESSION_KEY, "success");
    window.location.replace(window.location.origin + redirectTo);
  };

  /**
   * To show the login success after completing redirection if any.
   */
  useEffect(() => {
    const loginSuccessful = getSessionValue(
      HOT_FAIR_LOGIN_SUCCESSFUL_SESSION_KEY,
    );
    if (loginSuccessful == "success") {
      showSuccessToast(TOAST_NOTIFICATIONS.loginSuccess);
      removeSessionValue(HOT_FAIR_LOGIN_SUCCESSFUL_SESSION_KEY);
    }
  }, []);

  /**
   * Proceed with the oauth flow when the state and code are in the url params.
   */
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const code = params.get("code");
    const state = params.get("state");
    if (code && state && user === undefined) {
      authenticateUser(state, code);
    }
  }, [user]);

  /**
   * Proceed with the email verification flow when the uid and token are in the url params.
   */
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const uid = params.get("uid");
    const token = params.get("token");
    if (uid && token) {
      verifyUserEmail(uid, token);
    }
  }, []);

  // A first Hanko sign-in has a session but no fAIr account until the login app's onboarding runs.
  const startOnboardingIfNeeded = async () => {
    if (getSessionValue(HOT_FAIR_ONBOARDING_REDIRECT_SESSION_KEY)) return;
    const response = await fetch(`${BASE_API_URL}auth/status/`, {
      credentials: "include",
    });
    if (!response.ok) return;
    const status: { needs_onboarding?: boolean } = await response.json();
    if (!status.needs_onboarding) return;
    setSessionValue(HOT_FAIR_ONBOARDING_REDIRECT_SESSION_KEY, "sent");
    const params = new URLSearchParams({
      onboarding: "fair",
      return_to: window.location.origin,
      callback: `${BASE_API_URL}auth/onboarding/`,
    });
    window.location.assign(`${HANKO_URL}/app?${params}`);
  };

  /**
   * Retrieve the user profile information from the backend.
   * For Hanko auth, fetches from auth/me/ endpoint with credentials.
   * For legacy auth, uses authService.getUser().
   */
  const fetchUserProfile = async () => {
    setIsAuthLoading(true);
    try {
      if (AUTH_PROVIDER === "hanko" && !IS_DEV) {
        const response = await fetch(`${BASE_API_URL}auth/me/`, {
          credentials: "include",
        });
        if (response.ok) {
          removeSessionValue(HOT_FAIR_ONBOARDING_REDIRECT_SESSION_KEY);
          const userData = await response.json();
          if (!userData.img_url) {
            const hankoUser = JSON.parse(
              localStorage.getItem("hotosm-auth-user") || "{}",
            );
            if (hankoUser.avatarUrl) {
              userData.img_url = hankoUser.avatarUrl;
            }
          }
          setUser(userData);
          handleRedirection();
        } else {
          if (response.status === 429) showErrorToast(BUSY_ERROR_MESSAGE);
          if (response.status === 401) await startOnboardingIfNeeded();
          setUser(undefined);
        }
      } else {
        // Actually, only fetch this when token exists
        if (!token) {
          setUser(undefined);
          return;
        }

        const user = await authService.getUser();
        setUser(user);
        handleRedirection();
      }
    } catch (error) {
      if (AUTH_PROVIDER !== "hanko") {
        showErrorToast(
          error,
          isAxiosError(error) && error.response?.status === 401
            ? TOAST_NOTIFICATIONS.sessionExpired
            : undefined,
        );
      }
      setUser(undefined);
    } finally {
      setIsAuthLoading(false);
    }
  };

  useEffect(() => {
    if (AUTH_PROVIDER === "hanko") {
      fetchUserProfile();
    } else if (token) {
      fetchUserProfile();
    } else {
      setIsAuthLoading(false);
    }
  }, [token]);

  /**
   * Clean up and logout.
   */
  const logout = () => {
    setUser(undefined);
    if (AUTH_PROVIDER !== "hanko") {
      setToken(undefined);
      removeValue(HOT_FAIR_LOCAL_STORAGE_ACCESS_TOKEN_KEY);
    }
    showSuccessToast(TOAST_NOTIFICATIONS.logoutSuccess);
  };

  /**
   * Complete the oauth flow by exchanging code and state tokens for access token from the backend.
   * @param state The state token from OSM.
   * @param code The code token from OSM.
   */
  const authenticateUser = async (state: string, code: string) => {
    try {
      const data = await authService.authenticate(state, code);
      setValue(HOT_FAIR_LOCAL_STORAGE_ACCESS_TOKEN_KEY, data.access_token);
      setToken(data.access_token);
    } catch (error) {
      showErrorToast(error, TOAST_NOTIFICATIONS.authenticationFailed);
      // Delay for 5 seconds, incase it's the network speed.
      // Otherwise, redirect the user back to the home page.
      setTimeout(() => {
        window.location.href = APPLICATION_ROUTES.HOMEPAGE;
      }, 5000);
    }
  };

  /**
   * Complete the email verification flow by sending the uid and token to the backend.
   * @param uid The uid from the email.
   * @param token The token from the email.
   */
  const verifyUserEmail = async (uid: string, token: string) => {
    try {
      const data = await authService.verifyEmail(uid, token);
      if (data) {
        showSuccessToast(data.message);
        showSuccessToast("Redirecting you to your profile page...");
      }
      /**
       * Redirect the user to the profile page after 3 seconds.
       */
      setTimeout(() => {
        window.location.href = APPLICATION_ROUTES.PROFILE_SETTINGS;
      }, 3000);
    } catch (error) {
      showErrorToast(error);
      // Delay for 3 seconds, incase it's the network speed.
      // Otherwise, redirect the user back to the home page.
      setTimeout(() => {
        window.location.href = APPLICATION_ROUTES.HOMEPAGE;
      }, 3000);
    }
  };

  useEffect(() => {
    if (AUTH_PROVIDER !== "hanko") return;

    const handleLogin = (e: Event) => {
      const user = (e as CustomEvent).detail?.user;
      if (user) {
        localStorage.setItem("hotosm-auth-user", JSON.stringify(user));
      }
      fetchUserProfile();
    };

    const handleLogout = () => {
      localStorage.removeItem("hotosm-auth-user");
      setUser(undefined);
    };

    document.addEventListener("hanko-login", handleLogin);
    document.addEventListener("logout", handleLogout);
    return () => {
      document.removeEventListener("hanko-login", handleLogin);
      document.removeEventListener("logout", handleLogout);
    };
  }, []);

  /**
   * Refresh signed-in profiles once a minute. Stop on session rejection and
   * wait for the login flow to establish a session before polling again.
   */
  useEffect(() => {
    if (!isAuthenticated) return;

    const pollInterval = 60_000;
    let retryDelay = pollInterval;
    let cancelled = false;
    let timeoutId: ReturnType<typeof setTimeout>;
    const controller = new AbortController();

    const refreshProfile = async () => {
      let nextDelay = pollInterval;
      try {
        if (document.visibilityState === "hidden") return;

        if (AUTH_PROVIDER === "hanko" && !IS_DEV) {
          const response = await fetch(`${BASE_API_URL}auth/me/`, {
            credentials: "include",
            signal: controller.signal,
          });
          if (cancelled) return;

          if (response.status === 401 || response.status === 403) {
            cancelled = true;
            setUser(undefined);
            return;
          }

          if (!response.ok) {
            const retryAfter = response.headers.get("Retry-After");
            if (retryAfter) {
              const seconds = Number(retryAfter);
              const delay = Number.isFinite(seconds)
                ? seconds * 1000
                : Date.parse(retryAfter) - Date.now();
              if (Number.isFinite(delay)) {
                nextDelay = Math.max(pollInterval, delay);
              }
            }
            throw new Error(`Profile refresh failed (${response.status})`);
          }

          const userData: TUser = await response.json();
          if (!cancelled) {
            if (!userData.img_url) {
              const hankoUser = JSON.parse(
                localStorage.getItem("hotosm-auth-user") || "{}",
              );
              if (hankoUser.avatarUrl) {
                userData.img_url = hankoUser.avatarUrl;
              }
            }
            setUser(userData);
          }
        } else if (token) {
          const userData = await authService.getUser();
          if (!cancelled) setUser(userData);
        }
        retryDelay = pollInterval;
      } catch (error) {
        if (cancelled) return;
        if (isAxiosError(error) && error.response?.status === 401) {
          cancelled = true;
          setUser(undefined);
          setToken(undefined);
          showErrorToast(error, TOAST_NOTIFICATIONS.sessionExpired);
          return;
        }
        // Network errors and throttling do not mean the session has expired.
        retryDelay = Math.min(retryDelay * 2, 5 * pollInterval);
        nextDelay = Math.max(nextDelay, retryDelay);
      } finally {
        if (!cancelled) {
          timeoutId = setTimeout(refreshProfile, nextDelay);
        }
      }
    };

    timeoutId = setTimeout(refreshProfile, pollInterval);
    return () => {
      cancelled = true;
      clearTimeout(timeoutId);
      controller.abort();
    };
  }, [token, isAuthenticated]);

  return (
    <AuthContext.Provider
      value={{
        token: token || "",
        user: user as TUser,
        authenticateUser,
        logout,
        isAuthenticated,
        isAuthLoading,
        setUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

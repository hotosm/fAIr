// @ts-nocheck

import { describe, it, expect, vi, afterEach } from "vitest";
import { authService } from "../auth";
import { apiClient } from "@/services/api-client";
import { showErrorToast } from "@/utils";
import { API_ENDPOINTS } from "@/services/api-routes";

vi.mock("@/services/api-client");
vi.mock("@/utils");

describe("AuthService", () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  describe("getOAuthURL", () => {
    it("should return the OAuth URL", async () => {
      const mockResponse = { data: { login_url: "http://example.com" } };

      apiClient.get.mockResolvedValue(mockResponse);

      const result = await authService.getOAuthURL();

      expect(result).toEqual(mockResponse.data);
      expect(apiClient.get).toHaveBeenCalledWith(API_ENDPOINTS.LOGIN);
    });

    it("passes the request error on without a toast of its own", async () => {
      const failure = new Error("Network Error");
      apiClient.get.mockRejectedValue(failure);

      await expect(authService.getOAuthURL()).rejects.toBe(failure);
      expect(showErrorToast).not.toHaveBeenCalled();
    });
  });

  describe("initializeOAuthFlow", () => {
    it("should open a popup with the OAuth URL", async () => {
      const mockOAuthURL = { login_url: "http://example.com" };
      authService.getOAuthURL = vi.fn().mockResolvedValue(mockOAuthURL);
      window.open = vi.fn().mockReturnValue({});

      await authService.initializeOAuthFlow();

      expect(authService.getOAuthURL).toHaveBeenCalled();
      expect(window.open).toHaveBeenCalledWith(
        mockOAuthURL.login_url,
        "_parent",
        expect.any(String),
      );
    });

    it("throws without a toast of its own if the popup is blocked", async () => {
      const mockOAuthURL = { login_url: "http://example.com" };
      authService.getOAuthURL = vi.fn().mockResolvedValue(mockOAuthURL);
      window.open = vi.fn().mockReturnValue(null);

      await expect(authService.initializeOAuthFlow()).rejects.toThrow(
        "Popup blocked or not created.",
      );
      expect(showErrorToast).not.toHaveBeenCalled();
    });
  });

  describe("getUser", () => {
    it("should return the user data", async () => {
      const mockResponse = { data: { id: 1, name: "John Doe" } };
      apiClient.get.mockResolvedValue(mockResponse);

      const result = await authService.getUser();

      expect(result).toEqual(mockResponse.data);
      expect(apiClient.get).toHaveBeenCalledWith(API_ENDPOINTS.USER);
    });

    it("passes the request error on, so the caller can tell an expired session", async () => {
      const expired = { response: { status: 401 } };
      apiClient.get.mockRejectedValue(expired);

      await expect(authService.getUser()).rejects.toBe(expired);
      expect(showErrorToast).not.toHaveBeenCalled();
    });
  });

  describe("authenticate", () => {
    it("should return the authentication data", async () => {
      const mockResponse = { data: { access_token: "token" } };
      apiClient.get.mockResolvedValue(mockResponse);

      const result = await authService.authenticate("state", "code");

      expect(result).toEqual(mockResponse.data);
      expect(apiClient.get).toHaveBeenCalledWith(
        `${API_ENDPOINTS.AUTH_CALLBACK}?code=code&state=state`,
      );
    });

    it("passes the request error on without a toast of its own", async () => {
      const failure = new Error("Network Error");
      apiClient.get.mockRejectedValue(failure);

      const authenticating = authService.authenticate("state", "code"); // betterleaks:allow
      await expect(authenticating).rejects.toBe(failure);
      expect(showErrorToast).not.toHaveBeenCalled();
    });
  });
});

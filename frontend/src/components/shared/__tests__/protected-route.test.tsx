import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ProtectedRoute } from "../protected-route";

const auth = vi.hoisted(() => ({
  isAuthenticated: false,
  isAuthLoading: true,
}));
vi.mock("@/app/providers/auth-provider", () => ({ useAuth: () => auth }));
vi.mock("@/components/seo", () => ({ Head: () => null }));
afterEach(cleanup);

describe("ProtectedRoute session resolution", () => {
  it.each([true, false])(
    "waits for authentication before rendering protected content or sign-in (authenticated=%s)",
    (signedIn) => {
      auth.isAuthenticated = false;
      auth.isAuthLoading = true;
      const content = (
        <MemoryRouter>
          <ProtectedRoute>
            <p>Private page</p>
          </ProtectedRoute>
        </MemoryRouter>
      );
      const { rerender } = render(content);
      expect(
        screen.getByRole("status", { name: "Checking your session" }),
      ).toBeInTheDocument();
      expect(screen.queryByText("Private page")).not.toBeInTheDocument();
      expect(
        screen.queryByText(
          "Some pages, such as your map requests, are only for logged-in users. Log in to open this one.",
        ),
      ).not.toBeInTheDocument();

      auth.isAuthLoading = false;
      auth.isAuthenticated = signedIn;
      rerender(
        <MemoryRouter>
          <ProtectedRoute>
            <p>Private page</p>
          </ProtectedRoute>
        </MemoryRouter>,
      );
      expect(screen.queryByRole("status")).not.toBeInTheDocument();
      if (signedIn)
        expect(screen.getByText("Private page")).toBeInTheDocument();
      else {
        expect(screen.queryByText("Private page")).not.toBeInTheDocument();
        expect(
          screen.getByText(
            "Some pages, such as your map requests, are only for logged-in users. Log in to open this one.",
          ),
        ).toBeInTheDocument();
      }
    },
  );

  it("links a signed-out visitor to the home page", () => {
    auth.isAuthLoading = false;
    auth.isAuthenticated = false;
    render(
      <MemoryRouter>
        <ProtectedRoute>
          <p>Private page</p>
        </ProtectedRoute>
      </MemoryRouter>,
    );
    expect(
      screen.getByRole("link", { name: "Go to the home page" }),
    ).toHaveAttribute("href", "/");
  });
});

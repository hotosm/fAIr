import { afterEach, describe, expect, it, vi } from "vitest";
import { signInWithHanko } from "../hanko-sign-in";

vi.mock("@/config", () => ({
  HANKO_URL: "https://login.example.org",
  HOT_FAIR_ONBOARDING_REDIRECT_SESSION_KEY: "onboarding-redirect",
  HOT_FAIR_SESSION_REDIRECT_KEY: "redirect",
}));

afterEach(() => {
  sessionStorage.clear();
  vi.unstubAllGlobals();
});

describe("signInWithHanko", () => {
  it("remembers the page the user signed in from", () => {
    const href = "https://fair.example.org/try-fair?model=trees&area=1,2#map";
    const location = { origin: "https://fair.example.org", href };
    vi.stubGlobal("location", location);
    signInWithHanko();
    expect(sessionStorage.getItem("redirect")).toBe(
      "/try-fair?model=trees&area=1,2",
    );
    expect(location.href).toBe(
      `https://login.example.org/app?return_to=${encodeURIComponent(href)}`,
    );
  });

  it("lets a click on Log in send a new user to onboarding again", () => {
    vi.stubGlobal("location", { origin: "https://fair.example.org", href: "" });
    sessionStorage.setItem("onboarding-redirect", "sent");
    signInWithHanko("https://fair.example.org/try-fair");
    expect(sessionStorage.getItem("onboarding-redirect")).toBeNull();
  });

  it("remembers the page it is given to return to", () => {
    vi.stubGlobal("location", { origin: "https://fair.example.org", href: "" });
    signInWithHanko("https://fair.example.org/profile/map-requests?page=2");
    expect(sessionStorage.getItem("redirect")).toBe(
      "/profile/map-requests?page=2",
    );
  });
});

import {
  HANKO_URL,
  HOT_FAIR_ONBOARDING_REDIRECT_SESSION_KEY,
  HOT_FAIR_SESSION_REDIRECT_KEY,
} from "@/config";

/** Opens HOT sign-in and remembers the return page, because first-time sign-in lands on the home page. */
export const signInWithHanko = (returnTo: string = window.location.href) => {
  const page = new URL(returnTo, window.location.origin);
  sessionStorage.setItem(
    HOT_FAIR_SESSION_REDIRECT_KEY,
    page.pathname + page.search,
  );
  sessionStorage.removeItem(HOT_FAIR_ONBOARDING_REDIRECT_SESSION_KEY);
  window.location.href = `${HANKO_URL}/app?return_to=${encodeURIComponent(returnTo)}`;
};

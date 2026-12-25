import { APPLICATION_ROUTES, HOT_PRIVACY_POLICY_URL } from "./routes";
import { SHARED_CONTENT } from "@/constants";
import { TNavBarLinks, TFooterLinks } from "@/types";

export const navLinks: TNavBarLinks = [
  {
    title: SHARED_CONTENT.navbar.routes.exploreModels,
    href: APPLICATION_ROUTES.MODELS,
    active: false,
  },
  {
    title: SHARED_CONTENT.navbar.routes.exploreDatasets,
    href: APPLICATION_ROUTES.DATASETS,
    active: true,
  },
  {
    title: SHARED_CONTENT.navbar.routes.learn,
    href: APPLICATION_ROUTES.LEARN_BASE,
    active: true,
  },
  {
    title: SHARED_CONTENT.navbar.routes.about,
    href: APPLICATION_ROUTES.ABOUT,
    active: true,
  },
  {
    title: SHARED_CONTENT.navbar.routes.resources,
    href: APPLICATION_ROUTES.RESOURCES,
    active: false,
  },
];

/** Returns false for a disabled nav item and every route below it. */
export const isNavigationRouteEnabled = (pathname: string): boolean => {
  return !navLinks.some((link) => {
    if (link.active || !link.href) return false;

    const route = link.href.replace(/\/$/, "");
    return pathname === route || pathname.startsWith(`${route}/`);
  });
};

type TFooterGroupLinks = {
  groupOne: TFooterLinks;
  groupTwo: TFooterLinks;
};

export const footerLinks: TFooterGroupLinks = {
  groupOne: [
    {
      title: "explore models",
      route: APPLICATION_ROUTES.MODELS,
      active: false,
    },
    {
      title: "Datasets",
      route: APPLICATION_ROUTES.DATASETS,
      active: true,
    },
    {
      title: "Learn",
      route: APPLICATION_ROUTES.LEARN_BASE,
      active: true,
    },
    {
      title: "Documentation",
      route: "https://hotosm.github.io/fAIr/",
      isExternalLink: true,
      active: true,
    },
    {
      title: "GitHub",
      route: "https://github.com/hotosm/fAIr",
      isExternalLink: true,
      active: true,
    },
    {
      title: "fAIr models",
      route: "https://github.com/hotosm/fAIr-models",
      isExternalLink: true,
      active: true,
    },
  ],
  groupTwo: [
    {
      title: "resources",
      route: APPLICATION_ROUTES.RESOURCES,
      isExternalLink: false,
      active: false,
    },
    {
      title: "Privacy Policy",
      route: HOT_PRIVACY_POLICY_URL,
      isExternalLink: true,
      active: true,
    },
    {
      title: "About",
      route: APPLICATION_ROUTES.ABOUT,
      active: true,
    },
    {
      title: "Contact",
      route: "mailto:fair@hotosm.org",
      isExternalLink: true,
      active: true,
    },
  ],
};

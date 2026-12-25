import bbox from "@turf/bbox";
import type { Map } from "maplibre-gl";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { CloseIcon } from "@/components/ui/icons";
import {
  type TourPath,
  tourStepId,
  useTourStore,
} from "@/features/try-fair/utils/tour-store";
import { cn } from "@/utils";

type Rect = { x: number; y: number; width: number; height: number };
type Side = "right" | "left" | "bottom" | "top";

type TourStep = {
  title: string;
  body: string;
  /** What to do on the page to move on. A step without one has Next. */
  action?: string;
  /** The action is already done, e.g. a model picked before the tour: offer Next. */
  done?: boolean;
  target: () => Element | Rect | null;
  /** Sides to try first, e.g. above a feature so its valid or invalid buttons stay clear. */
  sides?: () => Side[];
};

type StartMappingTourProps = {
  /** Models are loaded, so the welcome offer can show. */
  ready: boolean;
  isAdvanced: boolean;
  isAuthenticated: boolean;
  isSmallViewport: boolean;
  /** Features can be marked valid or invalid now. */
  canMark: boolean;
  /** The model's features can be marked by a signed-in user. */
  canValidate: boolean;
  map: Map | null;
  predictions: GeoJSON.FeatureCollection | null;
  modelSelected: boolean;
  /** The sidebar has imagery for the model, for the Advanced path. */
  hasImagery: boolean;
  /** The Setup tab has imagery chosen, applied or not. */
  setupImageryChosen: boolean;
  /** The Setup tab's imagery is applied and nothing new is staged. */
  setupApplied: boolean;
  hasResults: boolean;
  hasMarks: boolean;
  isPredicting: boolean;
};

const GAP = 14;
const MARGIN = 12;
/** Small features still get a highlight big enough to see. */
const MIN_RING = 28;
const SPOTLIGHT_SHADOW =
  "0 0 0 9999px color-mix(in srgb, var(--hot-fair-color-dark) 50%, transparent)";

/** The first matching element on screen, from selectors in order of preference. */
const elementOf = (...selectors: string[]): Element | null => {
  for (const selector of selectors) {
    const element = document.querySelector(selector);
    const rect = element?.getBoundingClientRect();
    if (element && rect && rect.width > 0 && rect.height > 0) return element;
  }
  return null;
};

/** The first matching control on screen, from `data-tour` names in order of preference. */
const tourElement = (...names: string[]): Element | null =>
  elementOf(...names.map((name) => `[data-tour="${name}"]`));

/** The dialog on top, where the card must live to be reachable inside its focus trap. */
const topDialog = (): Element | null => {
  const open = document.querySelectorAll("sl-dialog[open]");
  return open[open.length - 1] ?? null;
};

/** The step's control is under a dialog or an open list, so the card would cover what the user is doing there. */
const isCovered = (found: Element | Rect | null, rect: Rect | null) => {
  if (document.querySelector("sl-dropdown[open]")) return true;
  if (!topDialog()) return false;
  if (!(found instanceof Element) || !rect) return true;
  const hit = document.elementFromPoint(
    rect.x + rect.width / 2,
    rect.y + rect.height / 2,
  );
  return (
    hit !== null && !found.contains(hit) && !hit.closest("[data-tour-card]")
  );
};

/** The valid and invalid buttons of a selected feature. */
const FEEDBACK_POPUP = "[data-feature-feedback-popup]";

/** The first predicted feature that is in view and not under a panel. */
const featureRect = (
  map: Map | null,
  predictions: GeoJSON.FeatureCollection | null,
): Rect | null => {
  if (!map || !predictions) return null;
  const canvas = map.getCanvas();
  const box = canvas.getBoundingClientRect();
  for (const feature of predictions.features) {
    if (!feature.geometry) continue;
    const [west, south, east, north] = bbox(feature);
    const topLeft = map.project([west, north]);
    const bottomRight = map.project([east, south]);
    const width = Math.max(bottomRight.x - topLeft.x, MIN_RING);
    const height = Math.max(bottomRight.y - topLeft.y, MIN_RING);
    const centreX = box.left + (topLeft.x + bottomRight.x) / 2;
    const centreY = box.top + (topLeft.y + bottomRight.y) / 2;
    if (
      centreX < box.left ||
      centreX > box.right ||
      centreY < box.top ||
      centreY > box.bottom
    ) {
      continue;
    }
    const onTop = document.elementFromPoint(centreX, centreY);
    // The prediction grid draws an SVG over the map canvas, and the tour card
    // over the feature it points at must not push it to the next one.
    if (
      onTop === canvas ||
      onTop instanceof SVGElement ||
      onTop?.closest("[data-tour-card]")
    ) {
      return {
        x: centreX - width / 2,
        y: centreY - height / 2,
        width,
        height,
      };
    }
  }
  return null;
};

const clamp = (value: number, min: number, max: number) =>
  Math.min(Math.max(value, min), max);

/** Where the card goes: the first side with room, else the bottom of the screen. */
const placeCard = (
  target: Rect | null,
  card: { width: number; height: number },
  sides: Side[],
): { x: number; y: number; side: Side | null } => {
  const width = window.innerWidth;
  const height = window.innerHeight;
  const bottomCentre = {
    x: (width - card.width) / 2,
    y: height - card.height - MARGIN * 2,
    side: null,
  };
  if (!target) return bottomCentre;
  const right = target.x + target.width;
  const bottom = target.y + target.height;
  const middleX = target.x + target.width / 2 - card.width / 2;
  const middleY = target.y + target.height / 2 - card.height / 2;
  const fits: Record<Side, boolean> = {
    right: right + GAP + card.width <= width - MARGIN,
    left: target.x - GAP - card.width >= MARGIN,
    bottom: bottom + GAP + card.height <= height - MARGIN,
    top: target.y - GAP - card.height >= MARGIN,
  };
  const side = sides.find((candidate) => fits[candidate]);
  if (!side) return bottomCentre;
  const position = {
    right: { x: right + GAP, y: middleY },
    left: { x: target.x - GAP - card.width, y: middleY },
    bottom: { x: middleX, y: bottom + GAP },
    top: { x: middleX, y: target.y - GAP - card.height },
  }[side];
  return {
    x: clamp(position.x, MARGIN, width - card.width - MARGIN),
    y: clamp(position.y, MARGIN, height - card.height - MARGIN),
    side,
  };
};

const sameRect = (a: Rect | null, b: Rect | null) =>
  a === b ||
  (a !== null &&
    b !== null &&
    Math.round(a.x) === Math.round(b.x) &&
    Math.round(a.y) === Math.round(b.y) &&
    Math.round(a.width) === Math.round(b.width) &&
    Math.round(a.height) === Math.round(b.height));

const firstSteps = (
  path: TourPath,
  {
    modelSelected,
    hasImagery,
    setupImageryChosen,
    setupApplied,
  }: StartMappingTourProps,
): TourStep[] => {
  if (path === "setup") {
    return [
      {
        title: "Choose what to map",
        body: "Select the feature you want fAIr to find.",
        target: () => tourElement("setup-feature"),
      },
      {
        title: "Choose imagery",
        body: "fAIr looks for features in this imagery.",
        action: "Select imagery",
        done: setupImageryChosen,
        target: () => tourElement("setup-imagery"),
      },
      {
        title: "Apply your setup",
        body: "fAIr picks its model for this feature.",
        action: "Select Apply",
        done: setupApplied,
        target: () => tourElement("setup-apply"),
      },
    ];
  }
  if (path === "advanced") {
    return [
      {
        title: "Start with a model",
        body: "Choose the model that finds what you want to map.",
        action: "Select a model",
        done: modelSelected,
        target: () => tourElement("sample", "model"),
      },
      {
        title: "Choose imagery",
        body: "fAIr looks for features in this imagery.",
        action: "Select imagery",
        done: hasImagery,
        target: () => tourElement("imagery"),
      },
    ];
  }
  return [
    {
      title: "Start with a sample",
      body: "Each sample is a model with imagery of one place.",
      action: "Select a sample",
      done: modelSelected,
      target: () => tourElement("sample", "model"),
    },
  ];
};

const tourSteps = (
  path: TourPath,
  props: StartMappingTourProps,
): TourStep[] => {
  const {
    isAuthenticated,
    isSmallViewport,
    canMark,
    canValidate,
    map,
    predictions,
    hasResults,
    hasMarks,
    isPredicting,
  } = props;
  const openMenu = isSmallViewport ? "Open Menu, then select" : "Select";
  return [
    ...firstSteps(path, props),
    {
      title: "Run the model",
      body: "fAIr looks for features inside the outlined box and shows them on the map. This can take some time.",
      action: isPredicting ? "Running the model" : "Select the Map button",
      done: hasResults,
      target: () => elementOf('[data-tour="map"] sl-button'),
    },
    predictions?.features.length === 0
      ? {
          title: "Nothing found this time",
          body: `fAIr didn't find any features in this area. Move the outlined box and select Map again, or select another ${path === "samples" ? "sample" : "model"}.`,
          target: () => null,
        }
      : canMark
        ? {
            title: "Validate the results",
            body: "Select a feature, then mark it valid or invalid.",
            action: "Validate a feature",
            done: hasMarks,
            // Once a feature is selected, point at its valid and invalid buttons.
            target: () =>
              elementOf(FEEDBACK_POPUP) ?? featureRect(map, predictions),
            sides: () =>
              document.querySelector(FEEDBACK_POPUP)
                ? ["bottom", "right", "left"]
                : ["top", "right", "left", "bottom"],
          }
        : !isAuthenticated && canValidate
          ? {
              title: "Validate the results",
              body: isSmallViewport
                ? "Log in to validate the results. Open Menu, then select Request larger area."
                : "Log in to validate the results.",
              target: () =>
                tourElement(isSmallViewport ? "menu" : "larger-area"),
            }
          : {
              title: "Download the results",
              body: `${openMenu} Download results to save them.`,
              target: () => tourElement(isSmallViewport ? "menu" : "download"),
            },
    {
      title: "Map a larger area",
      body: isAuthenticated
        ? `${openMenu} Request larger area and send a request. fAIr maps the area in the background. Find the results in Map Requests, under Dashboard.`
        : `Log in, then ${isSmallViewport ? "open Menu and select" : "select"} Request larger area. fAIr maps the area in the background.`,
      target: () => tourElement(isSmallViewport ? "menu" : "larger-area"),
    },
  ];
};

const tourButton =
  "h-10 rounded-lg px-4 text-xs font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";
const primaryButton = `${tourButton} bg-primary text-white hover:brightness-90`;
const defaultButton = `${tourButton} border border-gray-border bg-white text-dark hover:bg-off-white`;

/** Starts the tour from where the user is, for anyone who skipped the welcome offer. */
export const StartTourButton = ({ path }: { path: TourPath }) => {
  const start = useTourStore((state) => state.start);
  return (
    <button
      type="button"
      onClick={() => start(path)}
      className="rounded text-xs font-medium text-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
    >
      How it works
    </button>
  );
};

/**
 * The Start Mapping tour: a welcome offer on the first visit, then cards that
 * point at the real controls. Steps with an action move on when the user does it.
 */
export const StartMappingTour = (props: StartMappingTourProps) => {
  const { welcomed, step, path, start, close, next, back } = useTourStore();
  const steps = tourSteps(path, props);
  const stepsRef = useRef(steps);
  stepsRef.current = steps;
  const cardRef = useRef<HTMLDivElement>(null);
  const welcomeRef = useRef<HTMLDivElement>(null);
  const [target, setTarget] = useState<Rect | null>(null);
  const [covered, setCovered] = useState(false);
  const [container, setContainer] = useState<Element>(document.body);
  const [cardSize, setCardSize] = useState({ width: 300, height: 160 });
  const showWelcome = props.ready && !welcomed && step === null;

  // Follow the control as the page, the map or the phone sheet moves.
  useEffect(() => {
    if (step === null) return;
    let frame = 0;
    const follow = () => {
      const found = stepsRef.current[step].target();
      const rect =
        found instanceof Element ? found.getBoundingClientRect() : found;
      setTarget((previous) => (sameRect(previous, rect) ? previous : rect));
      setCovered(isCovered(found, rect));
      setContainer(topDialog() ?? document.body);
      frame = requestAnimationFrame(follow);
    };
    follow();
    return () => cancelAnimationFrame(frame);
  }, [step]);

  useEffect(() => {
    if (showWelcome) welcomeRef.current?.focus();
  }, [showWelcome]);

  // Screen reader and keyboard users land on each new step that is on screen.
  useEffect(() => {
    if (step !== null) cardRef.current?.focus();
  }, [step]);

  // Take focus only when it was dropped: on body, or on the dialog host, where Shoelace's shadow panel reports it.
  useEffect(() => {
    const active = document.activeElement;
    if (
      container !== document.body &&
      (active === document.body || active === container)
    ) {
      cardRef.current?.focus();
    }
  }, [container, covered]);

  useEffect(() => {
    const card = cardRef.current;
    if (!card) return;
    const observer = new ResizeObserver(() =>
      setCardSize({ width: card.offsetWidth, height: card.offsetHeight }),
    );
    observer.observe(card);
    return () => observer.disconnect();
  }, [step, covered, container]);

  useEffect(() => {
    if (step === null && !showWelcome) return;
    const onKeyDown = (event: KeyboardEvent) => {
      // Escape closes an open dialog first, e.g. the sample picker.
      if (
        event.key === "Escape" &&
        !document.querySelector("sl-dialog[open]")
      ) {
        // Cancelled so the picker that opens next doesn't close on the same key.
        if (showWelcome) event.preventDefault();
        close();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [step, showWelcome, close]);

  if (showWelcome) {
    return createPortal(
      <div
        className="fixed inset-0 z-[1000] flex items-center justify-center p-4"
        // Keeps focus inside the offer, where its Tab and Escape handling lives.
        onMouseDown={(event) => {
          if (!(event.target as Element).closest("button")) {
            event.preventDefault();
          }
        }}
        style={{
          background:
            "color-mix(in srgb, var(--hot-fair-color-dark) 40%, transparent)",
        }}
      >
        <div
          ref={welcomeRef}
          tabIndex={-1}
          role="dialog"
          aria-modal="true"
          aria-labelledby="start-mapping-tour-welcome"
          aria-describedby="start-mapping-tour-welcome-body"
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              // Cancelled so the picker that opens next doesn't close on the same key.
              event.preventDefault();
              event.stopPropagation();
              close();
            } else if (event.key === "Tab") {
              const buttons = event.currentTarget.querySelectorAll("button");
              const first = buttons[0];
              const last = buttons[buttons.length - 1];
              const edge = event.shiftKey ? first : last;
              const active = document.activeElement;
              if (active === edge || active === event.currentTarget) {
                event.preventDefault();
                (event.shiftKey ? last : first).focus();
              }
            }
          }}
          className="w-full max-w-[360px] rounded-xl bg-white p-5 shadow-xl outline-none"
        >
          <span className="mb-3 inline-block rounded-full bg-off-white px-2 py-0.5 text-xs text-grey">
            New here?
          </span>
          <h2
            id="start-mapping-tour-welcome"
            className="text-lg font-semibold leading-snug text-dark"
          >
            Map your first area with fAIr
          </h2>
          <p
            id="start-mapping-tour-welcome-body"
            className="mt-1 text-sm text-grey"
          >
            In a few short steps, you&apos;ll run an AI model on imagery of a
            real place and see what it finds.
            {!props.isAdvanced && " You don't need your own imagery."}
          </p>
          <div className="mt-5 flex items-center justify-between gap-3">
            <button type="button" onClick={close} className={defaultButton}>
              Explore on my own
            </button>
            <button
              type="button"
              onClick={() => start(props.isAdvanced ? "advanced" : "samples")}
              className={primaryButton}
            >
              Show me how
            </button>
          </div>
        </div>
      </div>,
      document.body,
    );
  }

  if (step === null || covered) return null;
  const current = steps[step];
  const isLast = step === steps.length - 1;
  const sides: Side[] = (
    current.sides?.() ?? ["right", "bottom", "top", "left"]
  ).filter(
    (candidate) =>
      !props.isSmallViewport || candidate === "bottom" || candidate === "top",
  );
  const { x, y, side } = placeCard(target, cardSize, sides);
  const arrowStyle =
    target && side
      ? side === "right" || side === "left"
        ? {
            top: clamp(
              target.y + target.height / 2 - y,
              16,
              cardSize.height - 16,
            ),
            [side === "right" ? "left" : "right"]: -6,
          }
        : {
            left: clamp(
              target.x + target.width / 2 - x,
              16,
              cardSize.width - 16,
            ),
            [side === "bottom" ? "top" : "bottom"]: -6,
          }
      : null;

  return createPortal(
    <>
      {target && (
        <div
          aria-hidden
          className="pointer-events-none fixed z-[1000] rounded-lg"
          style={{
            left: target.x - 6,
            top: target.y - 6,
            width: target.width + 12,
            height: target.height + 12,
            boxShadow: SPOTLIGHT_SHADOW,
          }}
        />
      )}
      <div
        ref={cardRef}
        data-tour-card
        tabIndex={-1}
        role="dialog"
        aria-labelledby="start-mapping-tour-title"
        onKeyDown={(event) => {
          // The card is not tabbable, so Shoelace's dialog focus trap would send Tab from it to the dialog's first control.
          if (event.key !== "Tab" || event.target !== event.currentTarget) {
            return;
          }
          event.preventDefault();
          event.stopPropagation();
          const buttons = event.currentTarget.querySelectorAll("button");
          buttons[event.shiftKey ? buttons.length - 1 : 0]?.focus();
        }}
        className="fixed z-[1001] w-[min(300px,calc(100vw-24px))] rounded-xl bg-white p-4 shadow-xl outline-none"
        style={{ left: x, top: y }}
      >
        {arrowStyle && (
          <span
            aria-hidden
            className="absolute size-3 -translate-x-1/2 rotate-45 bg-white"
            style={
              side === "right" || side === "left"
                ? { ...arrowStyle, transform: "translateY(-50%) rotate(45deg)" }
                : arrowStyle
            }
          />
        )}
        <div className="mb-1 flex items-center justify-between text-xs text-grey">
          <span>
            {step + 1} of {steps.length}
          </span>
          <button
            type="button"
            onClick={close}
            aria-label="Close tour"
            className="-m-1.5 rounded p-1.5 hover:text-dark focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            <CloseIcon className="size-3.5" />
          </button>
        </div>
        <h2
          id="start-mapping-tour-title"
          className="text-[15px] font-semibold text-dark"
        >
          {current.title}
        </h2>
        <p className="mt-1 text-[13px] leading-relaxed text-grey">
          {current.body}
        </p>
        <div className="mt-4 flex items-center justify-between gap-3">
          <div className="flex gap-1" aria-hidden>
            {steps.map((_, index) => (
              <span
                key={index}
                className={cn(
                  "h-1.5 rounded-full",
                  index === step ? "w-4 bg-primary" : "w-1.5 bg-gray-border",
                )}
              />
            ))}
          </div>
          <div className="flex items-center gap-3">
            {/* Apply closed the picker, so going back would point at nothing. */}
            {step > 0 && tourStepId(path, step - 1) !== "apply" && (
              <button
                type="button"
                onClick={back}
                className="-my-1 rounded px-1 py-1 text-xs text-grey hover:text-dark focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
              >
                Back
              </button>
            )}
            {current.action && !current.done ? (
              <span className="text-xs text-dark">{current.action}</span>
            ) : (
              <button type="button" onClick={next} className={primaryButton}>
                {isLast ? "Done" : "Next"}
              </button>
            )}
          </div>
        </div>
      </div>
    </>,
    container,
  );
};

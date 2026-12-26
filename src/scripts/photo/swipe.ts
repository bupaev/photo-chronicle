import { followDistance, swipeOutcome } from "@/lib/photo/swipe";

/**
 * The horizontal swipe to the previous or next photo: the photo moves with the finger, and
 * the neighbour (`warm.ts`) comes in beside it; then the photo slides out and the link is followed, or it springs
 * back. `is-swiping` on the stage shows the neighbours. It knows nothing about zoom: the photo
 * page's gestures (`gestures.ts`) and a video's swipe (`video-swipe.ts`) both drive it.
 */

const SWIPE_OUT_MS = 160;
const SPRING_MS = 200;
const VELOCITY_WINDOW_MS = 100;
/** Between the photo and its neighbour while both are in view, px. */
const GAP = 16;

type Swipe = {
  /** A touch went down at `x` (client pixels) at time `t` (ms). */
  begin(x: number, t: number): void;
  /** The finger moved by `dx` from where it went down, and is now at `x`. */
  follow(dx: number, x: number, t: number): void;
  /** The finger lifted: goes to the neighbour, or springs back. */
  finish(): void;
  /** The gesture was cancelled: springs back. */
  cancel(): void;
  /** Puts the photo back at once (a second finger joined). */
  snap(): void;
  /** Everything transient goes back to rest (leaving the page, a restore from the cache). */
  rest(): void;
};

function link(direction: "prev" | "next"): HTMLAnchorElement | null {
  return document.querySelector<HTMLAnchorElement>(`a[rel="${direction}"]:not([hidden])`);
}

/**
 * The next photo is already in its place, so there is nothing to fade; and while a view transition
 * runs, Chrome on Android takes a touch for its own pan and a quick second swipe would be lost.
 */
function skipTransition(event: PageSwapEvent): void {
  event.viewTransition?.skipTransition();
}

export function createSwipe(stage: HTMLElement, figure: HTMLElement): Swipe {
  let samples: { x: number; t: number }[] = [];
  let dx = 0;
  /** The navigation that follows a swipe out, once the photo has left the stage. */
  let navigation: number | undefined;
  /** Hides the neighbours once the photo has sprung back. */
  let settled: number | undefined;
  const previousBox = stage.querySelector<HTMLElement>("[data-neighbour=previous]");
  const nextBox = stage.querySelector<HTMLElement>("[data-neighbour=next]");

  const reducedMotion = (): boolean => matchMedia("(prefers-reduced-motion: reduce)").matches;

  /** From a photo's place to its neighbour's. */
  const step = (): number => stage.offsetWidth + GAP;

  function place(distance: number, duration: number): void {
    window.clearTimeout(settled);
    const move = (element: HTMLElement | null, to: number): void => {
      if (!element) return;
      element.style.transition = duration > 0 ? `translate ${duration}ms ease-out` : "none";
      element.style.translate = to === 0 ? "" : `${to}px 0`;
    };
    move(figure, distance);
    move(previousBox, distance - step());
    move(nextBox, distance + step());
    stage.classList.toggle("is-swiping", distance !== 0 || duration > 0);
    if (distance === 0 && duration > 0) {
      settled = window.setTimeout(() => stage.classList.remove("is-swiping"), duration);
    }
  }

  function velocity(): number {
    const last = samples.at(-1);
    if (!last) return 0;
    const from = samples.find((sample) => last.t - sample.t <= VELOCITY_WINDOW_MS) ?? last;
    return last.t === from.t ? 0 : (last.x - from.x) / (last.t - from.t);
  }

  function spring(): void {
    place(0, reducedMotion() ? 0 : SPRING_MS);
  }

  return {
    begin(x, t) {
      samples = [{ x, t }];
      dx = 0;
    },
    follow(distance, x, t) {
      dx = followDistance(distance, link("prev") !== null, link("next") !== null);
      place(dx, 0);
      samples.push({ x, t });
      if (samples.length > 12) samples.shift();
    },
    finish() {
      const previous = link("prev");
      const next = link("next");
      const outcome = swipeOutcome(dx, velocity(), figure.offsetWidth, previous !== null, next !== null);
      const target = outcome === "next" ? next : outcome === "previous" ? previous : null;
      if (!target) {
        spring();
        return;
      }
      if (reducedMotion()) {
        target.click();
        return;
      }
      place(outcome === "next" ? -step() : step(), SWIPE_OUT_MS);
      navigation = window.setTimeout(() => {
        window.addEventListener("pageswap", skipTransition, { once: true });
        target.click();
      }, SWIPE_OUT_MS);
    },
    cancel: spring,
    snap: () => place(0, 0),
    rest() {
      window.clearTimeout(navigation);
      dx = 0;
      samples = [];
      place(0, 0);
      figure.style.transition = "";
    },
  };
}

import { followDistance, swipeOutcome } from "@/lib/photo/swipe";

/**
 * The horizontal swipe to the previous or next photo: the photo moves with the finger, then
 * slides out and the link is followed, or springs back. It knows nothing about zoom: the photo
 * page's gestures (`gestures.ts`) and a video's swipe (`video-swipe.ts`) both drive it.
 */

const SWIPE_OUT_MS = 160;
const SPRING_MS = 200;
const VELOCITY_WINDOW_MS = 100;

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

export function createSwipe(stage: HTMLElement, figure: HTMLElement): Swipe {
  let samples: { x: number; t: number }[] = [];
  let dx = 0;
  /** The navigation that follows a swipe out, once the photo has left the stage. */
  let navigation: number | undefined;

  const reducedMotion = (): boolean => matchMedia("(prefers-reduced-motion: reduce)").matches;

  function place(distance: number, duration: number): void {
    figure.style.transition = duration > 0 ? `translate ${duration}ms ease-out` : "none";
    figure.style.translate = distance === 0 ? "" : `${distance}px 0`;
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
      place(outcome === "next" ? -stage.offsetWidth : stage.offsetWidth, SWIPE_OUT_MS);
      navigation = window.setTimeout(() => target.click(), SWIPE_OUT_MS);
    },
    cancel: spring,
    snap: () => place(0, 0),
    rest() {
      window.clearTimeout(navigation);
      dx = 0;
      samples = [];
      figure.style.transition = "";
      figure.style.translate = "";
    },
  };
}

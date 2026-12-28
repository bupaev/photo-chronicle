import { pinchGrid, pinchRelease, type Pinched } from "@/lib/grid/scale-gesture";
import type { Breakpoint } from "@/lib/grid/sizes";
import { COMPACT_QUERY, MOBILE_QUERY } from "@/lib/layout";
import type { GridScale } from "@/lib/preferences-config";
import { holdPhotoAt } from "@/scripts/grid-anchor";
import { activeOverlay } from "@/scripts/overlays/host";
import { getPreference, setPreference } from "@/scripts/preferences";

/**
 * Two-finger pinch over the grid, as in the photo apps: the grid grows and shrinks with the
 * fingers around the point between them, changes to the next size on the way (through all three in
 * one gesture) and glides to the exact size when a finger is lifted. How far the fingers must go
 * is in `lib/grid/scale-gesture.ts`; here the grid is drawn with a `scale()` over its real layout.
 */

const PINCHED_CLASS = "is-pinched";
const SETTLE_MS = 220;

type Pinch = {
  root: HTMLElement;
  /** The size and the finger distance at the start. */
  from: GridScale;
  distance: number;
  /** The point between the fingers at the start; the photo there stays there. */
  x: number;
  y: number;
  hold: () => void;
  now: Pinched;
};

function fingers(event: TouchEvent): { distance: number; x: number; y: number } | undefined {
  const [a, b] = [event.touches[0], event.touches[1]];
  if (!a || !b) return undefined;
  return {
    distance: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY),
    x: (a.clientX + b.clientX) / 2,
    y: (a.clientY + b.clientY) / 2,
  };
}

function breakpoint(): Breakpoint {
  if (matchMedia(MOBILE_QUERY).matches) return "mobile";
  return matchMedia(COMPACT_QUERY).matches ? "compact" : "wide";
}

function draw({ root, now }: Pinch): void {
  root.style.transform = `scale(${now.zoom})`;
}

/** Puts the held photo back at its height in the plain layout and zooms around that point. */
function place(pinch: Pinch): void {
  const { root, x, y } = pinch;
  root.style.transform = "none";
  pinch.hold();
  const rect = root.getBoundingClientRect();
  root.style.transformOrigin = `${x - rect.left}px ${y - rect.top}px`;
  draw(pinch);
}

function show(pinch: Pinch, next: Pinched): void {
  const resized = next.scale !== pinch.now.scale;
  pinch.now = next;
  if (!resized) {
    draw(pinch);
    return;
  }
  setPreference("gridScale", next.scale);
  place(pinch);
}

function clear({ root, hold }: Pinch): void {
  root.classList.remove(PINCHED_CLASS);
  root.style.transform = "";
  root.style.transformOrigin = "";
  // Months rendered on the way can have moved the photo.
  hold();
}

export function setUpPinch(gridSelector: string): void {
  let pinch: Pinch | undefined;
  /** Ends the glide after a pinch at once; set only while it runs. */
  let endGlide: (() => void) | undefined;

  function glide(done: Pinch): void {
    let animation: Animation | undefined;
    // Off-screen months get their real height a frame after a change of size.
    const frame = requestAnimationFrame(() => {
      place(done);
      if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
        endGlide?.();
        return;
      }
      animation = done.root.animate(
        { transform: [`scale(${done.now.zoom})`, "scale(1)"] },
        { duration: SETTLE_MS, easing: "ease-out", fill: "forwards" },
      );
      animation.onfinish = () => endGlide?.();
    });
    endGlide = () => {
      endGlide = undefined;
      cancelAnimationFrame(frame);
      animation?.cancel();
      clear(done);
    };
  }

  document.addEventListener(
    "touchstart",
    (event) => {
      endGlide?.();
      if (pinch || event.touches.length !== 2 || activeOverlay() !== null) return;
      if (!(event.target instanceof Element)) return;
      const root = event.target.closest<HTMLElement>(gridSelector);
      const start = fingers(event);
      if (!root || !start || start.distance === 0) return;
      const from = getPreference("gridScale");
      pinch = {
        root,
        from,
        ...start,
        hold: holdPhotoAt(start.x, start.y),
        now: { scale: from, zoom: 1 },
      };
      root.classList.add(PINCHED_CLASS);
      place(pinch);
    },
    { passive: true },
  );
  document.addEventListener(
    "touchmove",
    (event) => {
      if (!pinch) return;
      if (event.cancelable) event.preventDefault();
      const now = fingers(event);
      if (!now) return;
      const ratio = now.distance / pinch.distance;
      show(pinch, pinchGrid(pinch.from, pinch.now.scale, ratio, breakpoint()));
    },
    { passive: false },
  );
  // Any finger that leaves ends the pinch, so the two that are measured are always the same.
  const release = (): void => {
    if (!pinch) return;
    const done = pinch;
    pinch = undefined;
    show(done, pinchRelease(done.from, done.now, breakpoint()));
    glide(done);
  };
  document.addEventListener("touchend", release, { passive: true });
  document.addEventListener("touchcancel", release, { passive: true });
}

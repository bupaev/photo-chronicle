import { isGridScale, type GridScale } from "@/lib/preferences-config";
import {
  feedWheel,
  INITIAL_WHEEL,
  pinchStep,
  scaleForKey,
  stepScale,
  type WheelState,
} from "@/lib/timeline/scale-gesture";
import { getPreference, setPreference } from "@/scripts/preferences";

/**
 * Grid scale by gesture on pages with the justified grid: Ctrl/Cmd + wheel (which is also how a
 * trackpad pinch arrives), a two-finger pinch on touch, and the keys 1, 2 and 3. Every change
 * goes through the preferences module, so the controls and the stored choice follow. The photo
 * under the pointer stays about where it was.
 */

const GRID = ".tl-root";

function currentScale(): GridScale {
  const scale = getPreference("gridScale");
  return isGridScale(scale) ? scale : "medium";
}

function isEditable(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || target.closest("input, textarea, select") !== null;
}

function paletteOpen(): boolean {
  return document.documentElement.hasAttribute("data-palette-open");
}

/** The photo at a point, or the nearest one in the same row when the point is in a gap. */
function itemAt(x: number, y: number): HTMLElement | null {
  const hit = document.elementFromPoint(x, y)?.closest<HTMLElement>(".tl-item");
  if (hit) return hit;
  let best: HTMLElement | null = null;
  let bestDistance = Infinity;
  for (const item of document.querySelectorAll<HTMLElement>(".tl-item")) {
    const rect = item.getBoundingClientRect();
    if (rect.bottom < 0 || rect.top > innerHeight) continue;
    const dx = Math.max(rect.left - x, 0, x - rect.right);
    const dy = Math.max(rect.top - y, 0, y - rect.bottom);
    const distance = Math.hypot(dx, dy);
    if (distance < bestDistance) {
      best = item;
      bestDistance = distance;
    }
  }
  return best;
}

/** Changes the scale and scrolls so that the photo under (x, y) keeps its place on screen. */
function changeScale(next: GridScale, x: number, y: number): void {
  if (next === currentScale()) return;
  const anchor = itemAt(x, y);
  const before = anchor?.getBoundingClientRect();
  setPreference("gridScale", next);
  if (!anchor || !before) return;
  const correct = (): void => {
    const after = anchor.getBoundingClientRect();
    // Keep the same relative spot of the photo under the pointer, not just its top edge.
    const shareY = before.height > 0 ? (y - before.top) / before.height : 0;
    const wanted = y - shareY * after.height;
    window.scrollBy(0, after.top - wanted);
  };
  correct();
  // Images and content-visibility sections settle a frame later.
  requestAnimationFrame(correct);
}

function setUpWheel(): void {
  let state: WheelState = INITIAL_WHEEL;
  document.addEventListener(
    "wheel",
    (event) => {
      if (!(event.ctrlKey || event.metaKey)) return;
      if (!(event.target instanceof Element) || !event.target.closest(GRID)) return;
      // Over the grid, page zoom is replaced by the grid scale.
      event.preventDefault();
      if (paletteOpen()) return;
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 400 : 1;
      const result = feedWheel(state, event.deltaY * unit, event.timeStamp);
      state = result.state;
      if (result.step !== 0) {
        changeScale(stepScale(currentScale(), result.step), event.clientX, event.clientY);
      }
    },
    { passive: false },
  );
}

function setUpPinch(): void {
  let start: { distance: number; x: number; y: number } | undefined;
  let spent = false;

  const measure = (event: TouchEvent) => {
    const [a, b] = [event.touches[0], event.touches[1]];
    if (!a || !b) return null;
    return {
      distance: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY),
      x: (a.clientX + b.clientX) / 2,
      y: (a.clientY + b.clientY) / 2,
    };
  };

  document.addEventListener(
    "touchstart",
    (event) => {
      if (event.touches.length !== 2) return;
      if (!(event.target instanceof Element) || !event.target.closest(GRID)) return;
      start = measure(event) ?? undefined;
      spent = false;
    },
    { passive: true },
  );
  document.addEventListener(
    "touchmove",
    (event) => {
      if (!start || event.touches.length !== 2) return;
      if (event.cancelable) event.preventDefault();
      if (spent || paletteOpen()) return;
      const now = measure(event);
      if (!now) return;
      const step = pinchStep(start.distance, now.distance);
      if (step === 0) return;
      spent = true;
      changeScale(stepScale(currentScale(), step), start.x, start.y);
    },
    { passive: false },
  );
  const stop = (event: TouchEvent): void => {
    if (event.touches.length < 2) start = undefined;
  };
  document.addEventListener("touchend", stop, { passive: true });
  document.addEventListener("touchcancel", stop, { passive: true });
}

function setUpKeys(): void {
  document.addEventListener("keydown", (event) => {
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.shiftKey || isEditable(event.target) || paletteOpen()) return;
    const scale = scaleForKey(event.key);
    if (scale === null) return;
    event.preventDefault();
    // No pointer: keep what is in the middle of the screen where it is.
    changeScale(scale, innerWidth / 2, innerHeight / 2);
  });
}

if (document.querySelector(GRID)) {
  setUpWheel();
  setUpPinch();
  setUpKeys();
}

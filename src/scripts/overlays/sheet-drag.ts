import { MOBILE_QUERY } from "@/lib/layout";
import { sheetCloses } from "@/lib/sheet";

/**
 * Drags a bottom sheet down to close it, from anywhere on it. The gesture is the sheet's only
 * when it starts downwards with the content at its top; any other one scrolls the content or
 * moves a slider, as without this code. The dialog's CSS animates what follows the release.
 */

/** The speed is measured over the last moves, not the whole drag. */
const VELOCITY_WINDOW_MS = 80;

type Sample = { y: number; time: number };

export function bindSheetDrag(dialog: HTMLDialogElement, close: () => void): void {
  const phone = matchMedia(MOBILE_QUERY);
  const root = document.documentElement;
  let start: { x: number; y: number } | null = null;
  let dragging = false;
  let offset = 0;
  let samples: Sample[] = [];

  function place(to: number): void {
    offset = Math.max(0, to);
    dialog.style.translate = `0 ${offset}px`;
    // The scrim lightens with the drag (styles/base.scss).
    root.style.setProperty("--sheet-drag", String(offset / dialog.offsetHeight));
  }

  /** Hands the sheet back to its CSS, which moves it from where it is. */
  function release(): void {
    start = null;
    samples = [];
    if (!dragging) return;
    dragging = false;
    dialog.removeAttribute("data-dragging");
    dialog.style.removeProperty("translate");
    root.style.removeProperty("--sheet-drag");
  }

  function velocityNow(): number {
    const [first] = samples;
    const last = samples.at(-1);
    if (!first || !last || last.time === first.time) return 0;
    return (last.y - first.y) / (last.time - first.time);
  }

  dialog.addEventListener(
    "touchstart",
    (event) => {
      release();
      const [touch] = event.touches;
      if (!touch || event.touches.length > 1 || !phone.matches || dialog.scrollTop > 0) return;
      if (event.target instanceof Element && event.target.closest("input[type=range]")) return;
      start = { x: touch.clientX, y: touch.clientY };
    },
    { passive: true },
  );

  dialog.addEventListener(
    "touchmove",
    (event) => {
      const [touch] = event.touches;
      if (!start || !touch) return;
      if (!dragging) {
        const down = touch.clientY - start.y;
        if (down === 0 && touch.clientX === start.x) return;
        if (!event.cancelable || down <= Math.abs(touch.clientX - start.x)) {
          start = null;
          return;
        }
        dragging = true;
        dialog.setAttribute("data-dragging", "");
      }
      event.preventDefault();
      samples = samples.filter(({ time }) => event.timeStamp - time <= VELOCITY_WINDOW_MS);
      samples.push({ y: touch.clientY, time: event.timeStamp });
      place(touch.clientY - start.y);
    },
    { passive: false },
  );

  dialog.addEventListener("touchend", (event) => {
    if (!dragging) return;
    // A finger that rested before it was lifted has no speed left.
    samples = samples.filter(({ time }) => event.timeStamp - time <= VELOCITY_WINDOW_MS);
    const closes = sheetCloses({
      offset,
      velocity: velocityNow(),
      height: dialog.offsetHeight,
    });
    release();
    if (closes) close();
  });

  dialog.addEventListener("touchcancel", release);
}

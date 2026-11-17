import { followDistance, swipeAxis, swipeOutcome } from "@/lib/photo/swipe";
import {
  distanceBetween,
  midpoint,
  pinchView,
  SNAP_TO_FIT,
  type Point,
  type View,
} from "@/lib/photo/zoom";
import { activeOverlay } from "@/scripts/overlays/host";
import { onPageLeave, onPageRestore } from "@/scripts/page-lifecycle";
import type { ZoomController } from "@/scripts/photo/zoom";

/**
 * Pointer gestures on the photo: drag to pan and two-finger pinch while zoomed, a tap or click
 * to toggle zoom, and (touch, not zoomed) a horizontal swipe that moves the photo with the
 * finger and goes to the previous or next photo of the current context.
 */

/** Movement under this is still a tap or a click. */
const TAP_SLOP = 6;
const TAP_MS = 500;
/** A second tap this soon after the first is the same double-tap and does not toggle again. */
const DOUBLE_TAP_MS = 350;
const SWIPE_OUT_MS = 160;
const SPRING_MS = 200;
const VELOCITY_WINDOW_MS = 100;

type Tracked = {
  x: number;
  y: number;
  startX: number;
  startY: number;
  startTime: number;
};
type Mode = "idle" | "undecided" | "pan" | "pinch" | "swipe";

function link(direction: "prev" | "next"): HTMLAnchorElement | null {
  return document.querySelector<HTMLAnchorElement>(`a[rel="${direction}"]:not([hidden])`);
}

export function setUpGestures(zoom: ZoomController): void {
  const { stage, figure } = zoom;
  const pointers = new Map<number, Tracked>();
  let mode: Mode = "idle";
  let tap = false;
  let lastTouchToggle = 0;
  let panStart: View = zoom.view();
  let pinchStart: { view: View; mid: Point; distance: number } | undefined;
  let samples: { x: number; t: number }[] = [];
  let swipeDx = 0;
  /** The navigation that follows a swipe out, once the photo has left the stage. */
  let navigation: number | undefined;

  const reducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
  const point = (event: PointerEvent): Point => ({ x: event.clientX, y: event.clientY });

  function setSwipe(distance: number, duration: number): void {
    figure.style.transition = duration > 0 ? `translate ${duration}ms ease-out` : "none";
    figure.style.translate = distance === 0 ? "" : `${distance}px 0`;
  }

  function velocity(): number {
    const last = samples.at(-1);
    if (!last) return 0;
    const from =
      samples.find((sample) => last.t - sample.t <= VELOCITY_WINDOW_MS) ?? last;
    return last.t === from.t ? 0 : (last.x - from.x) / (last.t - from.t);
  }

  function finishSwipe(): void {
    const previous = link("prev");
    const next = link("next");
    const outcome = swipeOutcome(
      swipeDx,
      velocity(),
      figure.offsetWidth,
      previous !== null,
      next !== null,
    );
    const target = outcome === "next" ? next : outcome === "previous" ? previous : null;
    if (!target) {
      setSwipe(0, reducedMotion() ? 0 : SPRING_MS);
      return;
    }
    if (reducedMotion()) {
      target.click();
      return;
    }
    setSwipe(outcome === "next" ? -stage.offsetWidth : stage.offsetWidth, SWIPE_OUT_MS);
    navigation = window.setTimeout(() => target.click(), SWIPE_OUT_MS);
  }

  function beginPan(tracked: Tracked): void {
    mode = "pan";
    panStart = zoom.view();
    tracked.startX = tracked.x;
    tracked.startY = tracked.y;
  }

  stage.addEventListener("pointerdown", (event) => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    if (activeOverlay() !== null) return;
    if (!(event.target instanceof Node) || !figure.contains(event.target)) return;
    const tracked: Tracked = {
      x: event.clientX,
      y: event.clientY,
      startX: event.clientX,
      startY: event.clientY,
      startTime: event.timeStamp,
    };
    pointers.set(event.pointerId, tracked);
    stage.setPointerCapture(event.pointerId);
    zoom.refreshAvailability();
    if (pointers.size === 2) {
      tap = false;
      if (mode === "swipe") setSwipe(0, 0);
      const [a, b] = [...pointers.values()];
      if (a && b && (zoom.available() || zoom.zoomed())) {
        mode = "pinch";
        if (!zoom.zoomed()) zoom.prepare();
        pinchStart = {
          view: zoom.view(),
          mid: midpoint(a, b),
          distance: distanceBetween(a, b),
        };
      } else mode = "idle";
      return;
    }
    if (pointers.size > 2) return;
    tap = true;
    samples = [{ x: event.clientX, t: event.timeStamp }];
    swipeDx = 0;
    if (zoom.zoomed()) beginPan(tracked);
    else mode = event.pointerType === "mouse" ? "idle" : "undecided";
  });

  stage.addEventListener("pointermove", (event) => {
    const tracked = pointers.get(event.pointerId);
    if (!tracked) return;
    tracked.x = event.clientX;
    tracked.y = event.clientY;
    const dx = tracked.x - tracked.startX;
    const dy = tracked.y - tracked.startY;
    if (Math.hypot(dx, dy) > TAP_SLOP) tap = false;

    if (mode === "pinch" && pinchStart && pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      if (!a || !b) return;
      const { center, max } = zoom.geometry();
      zoom.set(
        pinchView(
          pinchStart.view,
          pinchStart.mid,
          pinchStart.distance,
          midpoint(a, b),
          distanceBetween(a, b),
          center,
          max,
        ),
      );
      return;
    }
    if (mode === "pan") {
      zoom.setDragging(!tap);
      if (!tap) zoom.set({ ...panStart, x: panStart.x + dx, y: panStart.y + dy });
      return;
    }
    if (mode === "undecided") {
      const axis = swipeAxis(dx, dy);
      if (axis === "y") mode = "idle";
      if (axis === "x") mode = "swipe";
    }
    if (mode === "swipe") {
      swipeDx = followDistance(dx, link("prev") !== null, link("next") !== null);
      setSwipe(swipeDx, 0);
      samples.push({ x: event.clientX, t: event.timeStamp });
      if (samples.length > 12) samples.shift();
    }
  });

  function end(event: PointerEvent, cancelled: boolean): void {
    const tracked = pointers.get(event.pointerId);
    if (!tracked) return;
    pointers.delete(event.pointerId);
    zoom.setDragging(false);

    if (mode === "pinch") {
      const remaining = [...pointers.values()][0];
      if (remaining && zoom.zoomed()) beginPan(remaining);
      else {
        mode = "idle";
        if (zoom.view().scale < SNAP_TO_FIT) zoom.reset();
      }
      return;
    }
    const wasSwipe = mode === "swipe";
    const wasTap =
      tap &&
      !cancelled &&
      event.timeStamp - tracked.startTime < TAP_MS &&
      pointers.size === 0;
    mode = "idle";
    tap = false;
    if (wasSwipe) {
      if (cancelled) setSwipe(0, reducedMotion() ? 0 : SPRING_MS);
      else finishSwipe();
      return;
    }
    if (!wasTap) return;
    if (event.pointerType !== "mouse") {
      if (event.timeStamp - lastTouchToggle < DOUBLE_TAP_MS) return;
      lastTouchToggle = event.timeStamp;
    }
    zoom.toggle(point(event));
    zoom.refreshAvailability();
  }

  // A mouse drag on an image would otherwise start the browser's own image drag and cancel ours.
  stage.addEventListener("dragstart", (event) => event.preventDefault());
  stage.addEventListener("pointerup", (event) => end(event, false));
  stage.addEventListener("pointercancel", (event) => end(event, true));

  /**
   * Everything transient goes back to rest. A swipe slides the photo fully out of view before it
   * follows the link; a page restored from the back/forward cache would show an empty stage.
   */
  function rest(): void {
    window.clearTimeout(navigation);
    pointers.clear();
    mode = "idle";
    tap = false;
    swipeDx = 0;
    samples = [];
    pinchStart = undefined;
    figure.style.transition = "";
    figure.style.translate = "";
    zoom.setDragging(false);
    zoom.reset(false);
  }
  onPageLeave(rest);
  onPageRestore(rest);
}

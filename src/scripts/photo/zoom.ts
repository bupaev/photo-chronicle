import {
  canZoomTo,
  clampPan,
  clampScale,
  FIT_VIEW,
  isZoomed,
  maxScale,
  MIN_ZOOMABLE,
  scaleAround,
  toggleScale,
  viewTransform,
  wheelScale,
  ZOOM_EASE_MS,
  type Point,
  type View,
} from "@/lib/photo/zoom";
import { activeOverlay } from "@/scripts/overlays/host";

/**
 * Zoom state and image handling of the photo page: a CSS transform on the photo box, the 4096
 * variant loaded when the zoom starts and the wheel. Pointer gestures (drag, pinch, tap) are in
 * `gestures.ts` and the keys in `keys.ts`; both drive this controller.
 *
 * This module is the only writer of the zoom state on the page, one writer per marker:
 * - `data-zoomed` on `<html>`: the photo is zoomed (CSS lifts the stage above the interface);
 * - `is-easing` on the figure: the transform animates (a key, a toggle), not while dragging;
 * - `is-dragging` on the stage: a drag is panning (the grabbing cursor);
 * - `data-zoomable` on the stage: the photo can be zoomed (the zoom-in cursor).
 */

/** One `+` / `-` key press. */
const KEY_STEP = 1.5;
/** Arrow key pan distance while zoomed. */
const PAN_STEP = 96;

export type ZoomController = {
  readonly stage: HTMLElement;
  readonly figure: HTMLElement;
  view(): View;
  zoomed(): boolean;
  /** False when the photo is already shown at or beyond 100% at fit. */
  available(): boolean;
  toggle(at?: Point): void;
  zoomBy(factor: number, at?: Point): void;
  reset(animate?: boolean): void;
  panBy(dx: number, dy: number): void;
  /** Measures the box and starts loading the zoom variant; call before the first zoomed view. */
  prepare(): void;
  /** Applies a view from a gesture: clamped, no animation. */
  set(view: View): void;
  /** Screen position of the unmoved box centre, and the bounds of the stage. */
  geometry(): { center: Point; max: number };
  /** Marks the stage while a drag pans the photo. */
  setDragging(dragging: boolean): void;
  /** Updates `data-zoomable` after the sizes may have changed. */
  refreshAvailability(): void;
};

function prefersReducedMotion(): boolean {
  return matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function createZoom(signal: AbortSignal): ZoomController | null {
  const stage = document.querySelector<HTMLElement>(".stage");
  const figure = stage?.querySelector<HTMLElement>("figure.photo") ?? null;
  const image = figure?.querySelector<HTMLImageElement>("img[data-photo-image]") ?? null;
  if (!stage || !figure || !image) return null;
  // Zoom is off for videos (the player is not an image; its page has swipe only, see video-swipe.ts).
  if (figure.hasAttribute("data-video-src")) return null;

  const root = document.documentElement;
  const buttons = document.querySelectorAll<HTMLButtonElement>("[data-zoom-toggle]");
  let view: View = FIT_VIEW;
  /** Screen position of the box centre without a transform; measured while at fit. */
  let center: Point = { x: 0, y: 0 };
  let naturalWidth = Number(figure.dataset["zoomWidth"]) || 0;
  let hires: Promise<void> | undefined;
  let easing: number | undefined;

  function measureCenter(): void {
    if (!figure) return;
    const rect = figure.getBoundingClientRect();
    center = {
      x: rect.left + rect.width / 2 - view.x,
      y: rect.top + rect.height / 2 - view.y,
    };
  }

  function max(): number {
    if (!figure) return 1;
    return maxScale(naturalWidth, window.devicePixelRatio || 1, figure.offsetWidth);
  }

  function available(): boolean {
    return max() >= MIN_ZOOMABLE;
  }

  /**
   * Where the zoomed photo may be seen: the whole window, above the rest of the interface. Not
   * `innerWidth` and `innerHeight`: Chrome on Android enlarges them when content sticks out of the page.
   */
  function area(): DOMRect {
    const viewport = window.visualViewport;
    if (!viewport) return new DOMRect(0, 0, window.innerWidth, window.innerHeight);
    const { width, height, scale } = viewport;
    return new DOMRect(0, 0, width * scale, height * scale);
  }

  function clamped(next: View): View {
    if (!figure) return next;
    const scale = clampScale(next.scale, max());
    if (scale <= 1) return FIT_VIEW;
    return clampPan(
      { ...next, scale },
      { width: figure.offsetWidth, height: figure.offsetHeight },
      area(),
      center,
    );
  }

  function sync(): void {
    if (!figure) return;
    const zoomedNow = isZoomed(view);
    figure.style.transform = viewTransform(view);
    root.toggleAttribute("data-zoomed", zoomedNow);
    for (const button of buttons) button.setAttribute("aria-pressed", String(zoomedNow));
  }

  function apply(next: View, animate: boolean): void {
    if (!figure) return;
    window.clearTimeout(easing);
    figure.classList.toggle("is-easing", animate && !prefersReducedMotion());
    if (animate) {
      easing = window.setTimeout(
        () => figure.classList.remove("is-easing"),
        ZOOM_EASE_MS + 50,
      );
    }
    view = clamped(next);
    sync();
  }

  /** Loads the zoom variant (AVIF, JPEG where unsupported) and swaps it in once decoded. */
  function loadHires(): Promise<void> {
    if (hires) return hires;
    const src = figure?.dataset["zoomSrc"];
    const fallback = figure?.dataset["zoomFallback"];
    if (!figure || !src || !fallback) return Promise.resolve();
    const picture = document.createElement("picture");
    const source = document.createElement("source");
    source.type = "image/avif";
    source.srcset = src;
    const photo = document.createElement("img");
    photo.alt = "";
    photo.decoding = "async";
    photo.src = fallback;
    picture.append(source, photo);
    picture.className = "hires";
    picture.setAttribute("aria-hidden", "true");
    hires = photo.decode().then(
      () => {
        // What the browser picked (4096 AVIF, or the JPEG where AVIF is unsupported) is what
        // 100% means.
        naturalWidth = photo.naturalWidth;
        figure.append(picture);
        figure.dataset["zoomLoaded"] = "";
        apply(view, false);
      },
      () => {
        // The larger image failed: stay with the one on screen and cap the zoom by it. The
        // current view may exceed the new limit: clamp it now (to fit when nothing is left to
        // zoom) and bring the markers and the cursor in line.
        naturalWidth = image?.naturalWidth ?? naturalWidth;
        hires = undefined;
        apply(view, false);
        controller.refreshAvailability();
      },
    );
    return hires;
  }

  function enter(): void {
    measureCenter();
    void loadHires();
  }

  function zoomTo(scale: number, at: Point | undefined, animate: boolean): void {
    if (!canZoomTo(view, max())) return;
    if (!isZoomed(view)) enter();
    const point = at ?? { x: center.x, y: center.y };
    apply(scaleAround(view, clampScale(scale, max()), point, center), animate);
  }

  // The box depends on the stage (window size, info panel): measure again or start over.
  const stageSize = (): string => `${stage.offsetWidth} ${stage.offsetHeight}`;
  let measured = stageSize();
  const resized = new ResizeObserver(() => {
    // The first call only reports the size there is: a zoom made before it stays.
    const changed = stageSize() !== measured;
    measured = stageSize();
    if (!isZoomed(view)) measureCenter();
    else if (changed) apply(FIT_VIEW, false);
  });
  resized.observe(stage);
  signal.addEventListener("abort", () => resized.disconnect(), { once: true });

  for (const button of buttons) {
    button.addEventListener("click", () => controller.toggle());
  }

  stage.addEventListener(
    "wheel",
    (event) => {
      if (activeOverlay() !== null) return;
      if (!canZoomTo(view, max())) return;
      event.preventDefault();
      const target = wheelScale(view.scale, event.deltaY, event.deltaMode, event.ctrlKey);
      if (view.scale <= 1 && target <= 1) return;
      if (!isZoomed(view)) enter();
      apply(
        scaleAround(
          view,
          clampScale(target, max()),
          { x: event.clientX, y: event.clientY },
          center,
        ),
        false,
      );
    },
    { passive: false },
  );

  const controller: ZoomController = {
    stage,
    figure,
    view: () => view,
    zoomed: () => isZoomed(view),
    available,
    toggle(at) {
      zoomTo(toggleScale(view.scale, max()), at, true);
    },
    zoomBy(factor, at) {
      zoomTo(view.scale * factor, at, true);
    },
    reset(animate = true) {
      apply(FIT_VIEW, animate);
    },
    panBy(dx, dy) {
      apply({ ...view, x: view.x + dx, y: view.y + dy }, true);
    },
    prepare: enter,
    set(next) {
      if (!isZoomed(view) && isZoomed(next)) enter();
      apply(next, false);
    },
    geometry: () => ({ center, max: max() }),
    setDragging: (dragging) => stage.classList.toggle("is-dragging", dragging),
    refreshAvailability: () => stage.toggleAttribute("data-zoomable", available()),
  };
  measureCenter();
  controller.refreshAvailability();
  return controller;
}

export { KEY_STEP, PAN_STEP };

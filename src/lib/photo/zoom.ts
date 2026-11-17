/**
 * Pure maths of the photo zoom. The photo is a box of its fitted size; the view is a CSS
 * transform `translate(x, y) scale(scale)` about the box's centre, so `scale` 1 is "fit" and
 * the largest scale shows the zoom variant at 100% (one image pixel per device pixel).
 */

export type Point = { x: number; y: number };
type Size = { width: number; height: number };
export type Rect = { left: number; top: number; right: number; bottom: number };
export type View = { scale: number; x: number; y: number };

export const FIT_VIEW: View = { scale: 1, x: 0, y: 0 };

/** Below this much more than "fit" a zoom is not worth offering. */
export const MIN_ZOOMABLE = 1.05;
/** A pinch or wheel that ends under this scale snaps back to fit. */
export const SNAP_TO_FIT = 1.04;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * The scale at which the zoom variant is shown at 100%: its pixels divided by the device pixel
 * ratio, relative to the fitted width. Never below 1 (fit is the smallest view).
 */
export function maxScale(
  naturalWidth: number,
  pixelRatio: number,
  fitWidth: number,
): number {
  if (naturalWidth <= 0 || pixelRatio <= 0 || fitWidth <= 0) return 1;
  return Math.max(1, naturalWidth / pixelRatio / fitWidth);
}

export function isZoomed(view: View): boolean {
  return view.scale > 1.001;
}

/**
 * Whether a zoom operation may proceed. Zooming in needs a limit worth offering; a view that is
 * already zoomed can always be operated on, so leaving the zoom is never refused (the limit may
 * have dropped after the zoom variant failed to load).
 */
export function canZoomTo(view: View, max: number): boolean {
  return isZoomed(view) || max >= MIN_ZOOMABLE;
}

/** Fit, or 100% when the photo is at fit (a click, `z`, the button). */
export function toggleScale(scale: number, max: number): number {
  return scale > SNAP_TO_FIT ? 1 : max;
}

/**
 * Scales to `scale` keeping the image point under `point` (screen coordinates) where it is.
 * `center` is the screen position of the box's centre without any transform.
 */
export function scaleAround(
  view: View,
  scale: number,
  point: Point,
  center: Point,
): View {
  // Offset of the anchored image point from the box centre, in unscaled box pixels.
  const ux = (point.x - center.x - view.x) / view.scale;
  const uy = (point.y - center.y - view.y) / view.scale;
  return {
    scale,
    x: point.x - center.x - ux * scale,
    y: point.y - center.y - uy * scale,
  };
}

/**
 * Keeps the photo from leaving `area`. In an axis where the scaled photo is larger than the
 * area it must cover it; in an axis where it is smaller it stays where it is (inside the area).
 */
export function clampPan(view: View, fit: Size, area: Rect, center: Point): View {
  const axis = (
    offset: number,
    size: number,
    start: number,
    end: number,
    centre: number,
  ): number => {
    const scaled = size * view.scale;
    if (scaled >= end - start) {
      return clamp(offset, end - centre - scaled / 2, start - centre + scaled / 2);
    }
    // Smaller than the area: entirely inside it, as close to the unmoved position as possible.
    return clamp(0, start - centre + scaled / 2, end - centre - scaled / 2);
  };
  return {
    scale: view.scale,
    x: axis(view.x, fit.width, area.left, area.right, center.x),
    y: axis(view.y, fit.height, area.top, area.bottom, center.y),
  };
}

/** `scale` limited to `[1, max]`. */
export function clampScale(scale: number, max: number): number {
  return clamp(scale, 1, max);
}

const LINE_HEIGHT = 16;
const PAGE_HEIGHT = 400;

/** Scale after a wheel event; a pinch on a trackpad (ctrl + wheel) sends small deltas, so it counts more. */
export function wheelScale(
  scale: number,
  deltaY: number,
  deltaMode: number,
  pinch: boolean,
): number {
  const unit = deltaMode === 1 ? LINE_HEIGHT : deltaMode === 2 ? PAGE_HEIGHT : 1;
  const speed = pinch ? 0.01 : 0.0015;
  return scale * Math.exp(-deltaY * unit * speed);
}

/**
 * View during a two-finger pinch. `start` was the view when the second finger came down, with
 * the fingers' midpoint `startMid` and distance `startDistance`; now they are at `mid` and
 * `distance`. The image point that was under the starting midpoint follows the midpoint, so a
 * pinch also pans.
 */
export function pinchView(
  start: View,
  startMid: Point,
  startDistance: number,
  mid: Point,
  distance: number,
  center: Point,
  max: number,
): View {
  const ratio = startDistance > 0 ? distance / startDistance : 1;
  const scale = clampScale(start.scale * ratio, max);
  const ux = (startMid.x - center.x - start.x) / start.scale;
  const uy = (startMid.y - center.y - start.y) / start.scale;
  return { scale, x: mid.x - center.x - ux * scale, y: mid.y - center.y - uy * scale };
}

export function distanceBetween(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export function midpoint(a: Point, b: Point): Point {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

/** The CSS `transform` of a view; empty for fit. */
export function viewTransform(view: View): string {
  if (!isZoomed(view)) return "";
  return `translate(${view.x.toFixed(2)}px, ${view.y.toFixed(2)}px) scale(${view.scale.toFixed(4)})`;
}

/** How long a zoom animates, ms; `photo-image.astro` has the same duration in its transition. */
export const ZOOM_EASE_MS = 220;

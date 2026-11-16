/** Pure rules of the horizontal swipe between photos (touch). */

export type SwipeOutcome = "next" | "previous" | "cancel";

/** A swipe goes through when it covers this share of the photo's width … */
export const DISTANCE_SHARE = 0.25;
/** … or is this fast (px per ms) and at least `MIN_FLICK` long. */
export const FLICK_VELOCITY = 0.5;
export const MIN_FLICK = 40;
/** Movement before the direction is decided. */
export const DECIDE_DISTANCE = 8;

/** Which way a gesture is going once it has moved `DECIDE_DISTANCE`: horizontal, vertical or undecided. */
export function swipeAxis(dx: number, dy: number): "x" | "y" | null {
  if (Math.hypot(dx, dy) < DECIDE_DISTANCE) return null;
  return Math.abs(dx) > Math.abs(dy) * 1.2 ? "x" : "y";
}

/**
 * What a released swipe does. Moving the photo left (negative `dx`) shows the next photo.
 * `hasPrevious` / `hasNext` say whether the context has a photo in that direction.
 */
export function swipeOutcome(
  dx: number,
  velocity: number,
  width: number,
  hasPrevious: boolean,
  hasNext: boolean,
): SwipeOutcome {
  const far = Math.abs(dx) >= width * DISTANCE_SHARE;
  const flick = Math.abs(velocity) >= FLICK_VELOCITY && Math.abs(dx) >= MIN_FLICK;
  if (!far && !flick) return "cancel";
  if (dx < 0) return hasNext ? "next" : "cancel";
  return hasPrevious ? "previous" : "cancel";
}

/** The photo follows the finger; with nothing in that direction it resists. */
export function followDistance(
  dx: number,
  hasPrevious: boolean,
  hasNext: boolean,
): number {
  const blocked = dx < 0 ? !hasNext : !hasPrevious;
  return blocked ? dx * 0.25 : dx;
}

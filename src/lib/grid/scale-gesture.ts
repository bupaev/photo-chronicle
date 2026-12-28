import { preferenceDefinitions, type GridScale } from "@/lib/preferences-config";
import { GRID_COLUMNS, type Breakpoint } from "./sizes";

/**
 * Changing the grid scale with a gesture: Ctrl/Cmd + wheel (a trackpad pinch arrives as
 * ctrl + wheel) and a two-finger pinch on touch. A wheel gesture moves one stop (small, medium,
 * large), however long it lasts, so the grid never races through all three. A pinch follows the
 * fingers through as many stops as they ask for.
 */

const STOPS = preferenceDefinitions.gridScale.values;

/** Accumulated wheel distance (px) that makes one step. */
const WHEEL_THRESHOLD = 60;
/** Wheel events further apart than this (ms) belong to different gestures. */
const WHEEL_QUIET_MS = 250;
/** A short pinch that ends before the next stop still goes there from this zoom on. */
const RELEASE_ZOOM = 1.2;
/** How far past the middle between two stops the fingers go before the grid changes: no flicker. */
const PINCH_HYSTERESIS = 1.05;
/** Past the smallest and the largest stop the grid gives way only this much (an exponent). */
const END_RESISTANCE = 0.3;

/** The stop after `current` in `direction` (+1 = larger photos); stays at the ends. */
export function stepScale(current: GridScale, direction: 1 | -1): GridScale {
  const index = STOPS.indexOf(current);
  return STOPS[Math.min(STOPS.length - 1, Math.max(0, index + direction))] ?? current;
}

export type WheelState = { total: number; lastTime: number; spent: boolean };

export const INITIAL_WHEEL: WheelState = { total: 0, lastTime: -Infinity, spent: false };

/**
 * Feeds one wheel event. Scrolling the wheel up (negative `delta`, or spreading fingers on a
 * trackpad) asks for larger photos and gives +1. After a step the gesture is spent until the
 * wheel has been quiet for `WHEEL_QUIET_MS`.
 */
export function feedWheel(
  state: WheelState,
  delta: number,
  now: number,
): { state: WheelState; step: 1 | -1 | 0 } {
  const fresh = now - state.lastTime > WHEEL_QUIET_MS;
  const base: WheelState = fresh ? { total: 0, lastTime: now, spent: false } : state;
  if (base.spent) return { state: { ...base, lastTime: now }, step: 0 };
  const total = base.total + delta;
  if (Math.abs(total) < WHEEL_THRESHOLD) {
    return { state: { total, lastTime: now, spent: false }, step: 0 };
  }
  return { state: { total: 0, lastTime: now, spent: true }, step: total < 0 ? 1 : -1 };
}

/** A grid under the fingers: the stop it is laid out at, and the zoom it is drawn with on top. */
export type Pinched = { scale: GridScale; zoom: number };

/** The width of a photo at a stop, as a share of the grid's. */
function photoShare(scale: GridScale, breakpoint: Breakpoint): number {
  return scale === "large" ? 1 : 1 / GRID_COLUMNS[scale][breakpoint];
}

/**
 * The grid when the fingers are `ratio` times as far apart as at the start, where it was at `from`;
 * `current` is the stop it is laid out at now. Photos keep the size the fingers give them: the grid
 * changes to the next stop about half way there, and the zoom makes up for the difference.
 */
export function pinchGrid(
  from: GridScale,
  current: GridScale,
  ratio: number,
  breakpoint: Breakpoint,
): Pinched {
  const share = photoShare(from, breakpoint) * ratio;
  let scale = current;
  for (const direction of [1, -1] as const) {
    for (;;) {
      const next = stepScale(scale, direction);
      if (next === scale) break;
      const middle = Math.sqrt(photoShare(scale, breakpoint) * photoShare(next, breakpoint));
      const past = direction === 1 ? share / middle : middle / share;
      if (past < PINCH_HYSTERESIS) break;
      scale = next;
    }
  }
  const zoom = share / photoShare(scale, breakpoint);
  const pastEnd = stepScale(scale, zoom > 1 ? 1 : -1) === scale;
  return { scale, zoom: pastEnd ? zoom ** END_RESISTANCE : zoom };
}

/** Where the grid goes when the fingers leave: a pinch that has not changed it yet may still do. */
export function pinchRelease(from: GridScale, now: Pinched, breakpoint: Breakpoint): Pinched {
  if (now.scale !== from) return now;
  const direction = now.zoom >= RELEASE_ZOOM ? 1 : now.zoom <= 1 / RELEASE_ZOOM ? -1 : 0;
  if (direction === 0) return now;
  const scale = stepScale(from, direction);
  if (scale === from) return now;
  return { scale, zoom: (now.zoom * photoShare(from, breakpoint)) / photoShare(scale, breakpoint) };
}

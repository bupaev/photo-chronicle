import { preferenceDefinitions, type GridScale } from "@/lib/preferences-config";

/**
 * Changing the grid scale with a gesture: Ctrl/Cmd + wheel (a trackpad pinch arrives as
 * ctrl + wheel) and a two-finger pinch on touch. A gesture moves one stop (small, medium, large),
 * however long it lasts, so the grid never races through all three.
 */

const STOPS = preferenceDefinitions.gridScale.values;

/** Accumulated wheel distance (px) that makes one step. */
export const WHEEL_THRESHOLD = 60;
/** Wheel events further apart than this (ms) belong to different gestures. */
export const WHEEL_QUIET_MS = 250;
/** A pinch that changed the finger distance by this ratio makes one step. */
export const PINCH_RATIO = 1.3;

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

/** One step for a pinch that has spread (+1) or closed (-1) enough, else 0. */
export function pinchStep(startDistance: number, distance: number): 1 | -1 | 0 {
  if (startDistance <= 0) return 0;
  const ratio = distance / startDistance;
  if (ratio >= PINCH_RATIO) return 1;
  if (ratio <= 1 / PINCH_RATIO) return -1;
  return 0;
}

/** Number keys `1`, `2`, `3` choose small, medium, large. */
export function scaleForKey(key: string): GridScale | null {
  const index = ["1", "2", "3"].indexOf(key);
  return index === -1 ? null : (STOPS[index] ?? null);
}

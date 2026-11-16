import type { GridScale } from "@/lib/preferences-config";

/**
 * The spacing slider has five fixed positions; the stored value is the position (0-4), the gap in
 * pixels is the base that each grid scale multiplies. The same rules are written in CSS in
 * src/styles/timeline.scss (`--gap-base`, `--gap`); this module is what `sizes` is computed from.
 */
export const GAP_BASES = [0, 2, 4, 8, 12] as const;

/** The position that reproduces the original 8 / 16 / 24 px gaps. */
export const DEFAULT_GAP_INDEX = 3;

export type GapBreakpoint = "mobile" | "compact" | "wide";

/** On a phone the small and medium grids never use more than this base. */
const MOBILE_BASE_CAP = 8;

const MULTIPLIER: Record<GridScale, number> = { small: 1, medium: 2, large: 3 };
const MOBILE_MULTIPLIER: Record<GridScale, number> = { small: 1, medium: 1, large: 2 };

/** The slider position from a stored or typed value; anything else is the default. */
export function parseGapIndex(value: unknown): number {
  const index = typeof value === "string" || typeof value === "number" ? Number(value) : NaN;
  return Number.isInteger(index) && index >= 0 && index < GAP_BASES.length
    ? index
    : DEFAULT_GAP_INDEX;
}

/** The base gap in pixels for a slider position. */
export function gapBase(index: number): number {
  return GAP_BASES[parseGapIndex(index)] ?? GAP_BASES[DEFAULT_GAP_INDEX];
}

/** Gap between photos in pixels for a slider position, grid scale and breakpoint. */
export function gridGap(index: number, scale: GridScale, breakpoint: GapBreakpoint): number {
  const base = gapBase(index);
  if (breakpoint !== "mobile") return base * MULTIPLIER[scale];
  const capped = scale === "large" ? base : Math.min(base, MOBILE_BASE_CAP);
  return capped * MOBILE_MULTIPLIER[scale];
}

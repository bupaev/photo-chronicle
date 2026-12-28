import {
  COMPACT_QUERY,
  CONTENT_PADDING,
  GRID_MAX_WIDTH,
  MOBILE_QUERY,
  RAIL_WIDTH,
} from "@/lib/layout";
import type { GridScale } from "@/lib/preferences-config";
import { DEFAULT_GAP_INDEX, gridGap } from "./gap";

/**
 * Layout targets from docs/ui-spec.md, mirrored in src/styles/timeline.scss: `n` landscape 3:2
 * photos per row, per scale and breakpoint. The gap comes from `gap.ts`.
 */
export const GRID_COLUMNS = {
  small: { mobile: 3, compact: 4, wide: 6 },
  medium: { mobile: 2, compact: 2, wide: 3 },
} as const;

export type RailMode = "full" | "compact";

/** Grid width at each breakpoint: viewport minus rail and padding, capped at the content column. */
function gridWidth(breakpoint: Breakpoint, rail: RailMode): string {
  if (breakpoint === "mobile") return "(100vw - 16px)";
  const taken = RAIL_WIDTH[rail][breakpoint] + 2 * CONTENT_PADDING;
  return breakpoint === "compact"
    ? `(100vw - ${taken}px)`
    : `min(100vw - ${taken}px, ${GRID_MAX_WIDTH}px)`;
}

/** Rows stretch a little to fill, and mixed aspect ratios shift widths: ask for 10% more. */
const HEADROOM = 1.1;

const round = (value: number): number => Math.round(value * 1000) / 1000;

export type Breakpoint = "mobile" | "compact" | "wide";

/** Width of an item in a justified row: its share of a 3:2 slot, `ar / 1.5` of the slot width. */
function slotWidth(
  scale: "small" | "medium",
  breakpoint: Breakpoint,
  aspectRatio: number,
  gapIndex: number,
  rail: RailMode,
): string {
  const n = GRID_COLUMNS[scale][breakpoint];
  const gap = gridGap(gapIndex, scale, breakpoint);
  const factor = round((aspectRatio / 1.5) * HEADROOM);
  return `min(${gridWidth(breakpoint, rail)}, calc((${gridWidth(breakpoint, rail)} - ${(n - 1) * gap}px) / ${n} * ${factor}))`;
}

/**
 * `sizes` for a timeline image. In the justified grid an item is about `ar / 1.5` of one of `n`
 * equal slots; in the large scale it is `min(grid width, 85vh * ar)`.
 */
export function sizesFor(
  scale: GridScale,
  aspectRatio: number,
  gapIndex = DEFAULT_GAP_INDEX,
  rail: RailMode = "full",
): string {
  if (scale === "large") {
    const height = `${round(85 * aspectRatio)}vh`;
    return [
      `${MOBILE_QUERY} min(${gridWidth("mobile", rail)}, ${height})`,
      `${COMPACT_QUERY} min(${gridWidth("compact", rail)}, ${height})`,
      `min(${gridWidth("wide", rail)}, ${height})`,
    ].join(", ");
  }
  return [
    `${MOBILE_QUERY} ${slotWidth(scale, "mobile", aspectRatio, gapIndex, rail)}`,
    `${COMPACT_QUERY} ${slotWidth(scale, "compact", aspectRatio, gapIndex, rail)}`,
    slotWidth(scale, "wide", aspectRatio, gapIndex, rail),
  ].join(", ");
}

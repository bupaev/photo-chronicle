import type { GridScale } from "@/lib/preferences-config";
import { DEFAULT_GAP_INDEX, gridGap } from "./gap";

/**
 * Layout targets from docs/ui-spec.md, mirrored in src/styles/timeline.scss: `n` landscape 3:2
 * photos per row, per scale and breakpoint. The gap comes from `gap.ts`.
 */
const LAYOUT = {
  small: { mobile: 3, compact: 4, wide: 6 },
  medium: { mobile: 2, compact: 2, wide: 3 },
} as const;

const MOBILE_QUERY = "(max-width: 768px)";
const COMPACT_QUERY = "(max-width: 1215px)";

export type RailMode = "full" | "compact";

/** Width of the navigation rail in px (docs/ui-spec.md), mirrored from `--rail-width`. */
const RAIL_WIDTH = {
  full: { compact: 80, wide: 168 },
  compact: { compact: 56, wide: 56 },
} as const;

/** The content column's padding on each side next to the rail. */
const CONTENT_PADDING = 24;

/** Grid width at each breakpoint: viewport minus rail and padding, capped at the content column. */
function gridWidth(breakpoint: Breakpoint, rail: RailMode): string {
  if (breakpoint === "mobile") return "(100vw - 16px)";
  const taken = RAIL_WIDTH[rail][breakpoint] + 2 * CONTENT_PADDING;
  return breakpoint === "compact"
    ? `(100vw - ${taken}px)`
    : `min(100vw - ${taken}px, 1352px)`;
}

/** Rows stretch a little to fill, and mixed aspect ratios shift widths: ask for 10% more. */
const HEADROOM = 1.1;

const round = (value: number): number => Math.round(value * 1000) / 1000;

type Breakpoint = "mobile" | "compact" | "wide";

/** Width of an item in a justified row: its share of a 3:2 slot, `ar / 1.5` of the slot width. */
function slotWidth(
  scale: "small" | "medium",
  breakpoint: Breakpoint,
  aspectRatio: number,
  gapIndex: number,
  rail: RailMode,
): string {
  const n = LAYOUT[scale][breakpoint];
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

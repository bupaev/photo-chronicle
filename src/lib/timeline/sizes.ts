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

/** Grid width at each breakpoint: viewport minus rail and padding, capped at the content column. */
const GRID_WIDTH = {
  mobile: "(100vw - 16px)",
  compact: "(100vw - 128px)",
  wide: "min(100vw - 216px, 1352px)",
} as const;

/** Rows stretch a little to fill, and mixed aspect ratios shift widths: ask for 10% more. */
const HEADROOM = 1.1;

const round = (value: number): number => Math.round(value * 1000) / 1000;

type Breakpoint = keyof typeof GRID_WIDTH;

/** Width of an item in a justified row: its share of a 3:2 slot, `ar / 1.5` of the slot width. */
function slotWidth(
  scale: "small" | "medium",
  breakpoint: Breakpoint,
  aspectRatio: number,
  gapIndex: number,
): string {
  const n = LAYOUT[scale][breakpoint];
  const gap = gridGap(gapIndex, scale, breakpoint);
  const factor = round((aspectRatio / 1.5) * HEADROOM);
  return `min(${GRID_WIDTH[breakpoint]}, calc((${GRID_WIDTH[breakpoint]} - ${(n - 1) * gap}px) / ${n} * ${factor}))`;
}

/**
 * `sizes` for a timeline image. In the justified grid an item is about `ar / 1.5` of one of `n`
 * equal slots; in the large scale it is `min(grid width, 85vh * ar)`.
 */
export function sizesFor(
  scale: GridScale,
  aspectRatio: number,
  gapIndex = DEFAULT_GAP_INDEX,
): string {
  if (scale === "large") {
    const height = `${round(85 * aspectRatio)}vh`;
    return [
      `${MOBILE_QUERY} min(${GRID_WIDTH.mobile}, ${height})`,
      `${COMPACT_QUERY} min(${GRID_WIDTH.compact}, ${height})`,
      `min(${GRID_WIDTH.wide}, ${height})`,
    ].join(", ");
  }
  return [
    `${MOBILE_QUERY} ${slotWidth(scale, "mobile", aspectRatio, gapIndex)}`,
    `${COMPACT_QUERY} ${slotWidth(scale, "compact", aspectRatio, gapIndex)}`,
    slotWidth(scale, "wide", aspectRatio, gapIndex),
  ].join(", ");
}

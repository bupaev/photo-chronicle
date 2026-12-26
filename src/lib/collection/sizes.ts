import {
  COMPACT_QUERY,
  CONTENT_PADDING,
  GRID_MAX_WIDTH,
  MOBILE_QUERY,
  RAIL_WIDTH,
  STORY_MAX_WIDTH,
} from "@/lib/layout";

/** Viewport width taken by the wide rail and the content padding. */
const WIDE_TAKEN = RAIL_WIDTH.full.wide + 2 * CONTENT_PADDING;

const round = (value: number): number => Math.round(value * 100) / 100;

/**
 * `sizes` for a card in the album and story lists: one column on mobile, two with the compact
 * rail, three beside the wide rail; the column is capped at the 1400 px content width. The small
 * cards of the tag list are half as wide: twice the columns.
 */
export function cardSizes(small = false): string {
  if (small) {
    return [
      `${MOBILE_QUERY} calc((100vw - 28px) / 2)`,
      `${COMPACT_QUERY} calc((100vw - 164px) / 4)`,
      `calc((min(100vw - ${WIDE_TAKEN}px, ${GRID_MAX_WIDTH}px) - 60px) / 6)`,
    ].join(", ");
  }
  return [
    `${MOBILE_QUERY} calc(100vw - 16px)`,
    `${COMPACT_QUERY} calc((100vw - 148px) / 2)`,
    `calc((min(100vw - ${WIDE_TAKEN}px, ${GRID_MAX_WIDTH}px) - 40px) / 3)`,
  ].join(", ");
}

/**
 * `sizes` for a photo that takes `widthPercent` of a story row (the story column is at most
 * 1360 px wide and the viewport minus the rail and padding below that); full width on mobile.
 */
export function storyPhotoSizes(widthPercent: number): string {
  const share = round(widthPercent / 100);
  return [
    `${MOBILE_QUERY} 100vw`,
    `calc(min(100vw - ${WIDE_TAKEN}px, ${STORY_MAX_WIDTH}px) * ${share})`,
  ].join(", ");
}

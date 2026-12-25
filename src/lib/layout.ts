/**
 * Layout constants that TypeScript needs (the `sizes` attributes, the settings sheet). The same
 * numbers are written in SCSS (`src/styles/variables.scss`, `tokens.scss`, `mixins.scss`);
 * docs/ui-spec.md names both. `tests/layout-constants.test.ts` fails when they differ.
 */

/** Below the rail: bottom bar, no navigation rail (`mixins.mobile`). */
export const MOBILE_QUERY = "(max-width: 768px)";
/** Narrow rail range, up to the wide rail (`mixins.rail-compact`). */
export const COMPACT_QUERY = "(max-width: 1215px)";

/** Width of the navigation rail in px, by rail mode and breakpoint (`--rail-width`). */
export const RAIL_WIDTH = {
  full: { compact: 80, wide: 168 },
  compact: { compact: 56, wide: 56 },
} as const;

/**
 * The content column's padding on each side next to the rail. The column starts at the rail, so this is
 * also the one gutter between the rail and the page (the map takes it as its left margin).
 */
export const CONTENT_PADDING = 24;

/** Widest the photo grid gets (the 1400 px content width minus its padding). */
export const GRID_MAX_WIDTH = 1352;

/** Widest the story column gets. */
export const STORY_MAX_WIDTH = 1360;

/**
 * `sizes` for the photo page image. Mirrors the geometry in the photo page components
 * (photo-image.astro, info-panel.astro): the image fits inside the free area and is never wider
 * than the viewport allows.
 *
 * Desktop and tablet: the area is the viewport minus the arrow columns (2 x 72 px) and, when the
 * info panel is open, its 340 px; its height is the viewport minus toolbar, filmstrip and gaps.
 * Mobile (< 769 px): full width, minus toolbar, filmstrip and bottom bar in height.
 */
import { MOBILE_QUERY } from "@/lib/layout";

/** Mirrored in `pages/photo/[id].astro` and `photo-toolbar.astro` (`tests/layout-constants.test.ts`). */
export const PHOTO_LAYOUT = {
  /** The info panel column. */
  PANEL_WIDTH: 340,
  /** The stage's side padding, twice. */
  ARROWS_WIDTH: 144,
  /** Toolbar 64, filmstrip 88 and the stage's bottom padding 8. */
  DESKTOP_CHROME_HEIGHT: 160,
  /** Toolbar 56, filmstrip 72 and the bottom bar 56. */
  MOBILE_CHROME_HEIGHT: 184,
} as const;

const { PANEL_WIDTH, ARROWS_WIDTH, DESKTOP_CHROME_HEIGHT, MOBILE_CHROME_HEIGHT } = PHOTO_LAYOUT;

const round = (value: number): number => Math.round(value * 10000) / 10000;

export function photoSizes(aspectRatio: number, infoOpen: boolean): string {
  const ratio = round(aspectRatio);
  const side = ARROWS_WIDTH + (infoOpen ? PANEL_WIDTH : 0);
  return [
    `${MOBILE_QUERY} min(100vw, calc((100vh - ${MOBILE_CHROME_HEIGHT}px) * ${ratio}))`,
    `min(100vw - ${side}px, calc((100vh - ${DESKTOP_CHROME_HEIGHT}px) * ${ratio}))`,
  ].join(", ");
}

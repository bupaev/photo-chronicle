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

const PANEL_WIDTH = 340;
const ARROWS_WIDTH = 144;
const DESKTOP_CHROME_HEIGHT = 160;
const MOBILE_CHROME_HEIGHT = 184;

const round = (value: number): number => Math.round(value * 10000) / 10000;

export function photoSizes(aspectRatio: number, infoOpen: boolean): string {
  const ratio = round(aspectRatio);
  const side = ARROWS_WIDTH + (infoOpen ? PANEL_WIDTH : 0);
  return [
    `${MOBILE_QUERY} min(100vw, calc((100vh - ${MOBILE_CHROME_HEIGHT}px) * ${ratio}))`,
    `min(100vw - ${side}px, calc((100vh - ${DESKTOP_CHROME_HEIGHT}px) * ${ratio}))`,
  ].join(", ");
}

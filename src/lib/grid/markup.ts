import { itemVariantUrl, mediaBase, spriteUrl, timelineVariants } from "@/lib/media";
import { GRID_FALLBACK_EDGE } from "@/lib/media-spec";
import type { GridScale } from "@/lib/preferences-config";
import { escapeHtml } from "@/lib/html";
import { photoHref } from "@/lib/photo/href";
import { aspectRatio, resolveAlt, type GridItem } from "./item";
import { sizesFor, type RailMode } from "./sizes";
import { renderBadge, videoName } from "./video";

/**
 * The only place that writes timeline markup. The Astro page inserts the result with `set:html`
 * and the client loader appends it, so server and client items are identical.
 */

type ItemOptions = {
  /** Scale used for `sizes`; the build always uses the default, the client the current one. */
  scale?: GridScale;
  /** Spacing slider position for `sizes` (0-4); the default position when omitted. */
  gap?: number;
  /** Navigation rail mode for `sizes`; the wide rail when omitted. */
  rail?: RailMode;
  /** Above-the-fold items: loaded eagerly with high priority. */
  eager?: boolean;
  /** Media base URL; defaults to `PUBLIC_MEDIA_BASE`. */
  base?: string;
  /** Appended to the photo link so that the photo page knows where it was opened from. */
  contextQuery?: string;
  /** The section the photo links stay in (`/u/<slug>`); empty on the public site. */
  hrefBase?: string;
};

/** `srcset` of the grid variants with their real pixel widths. */
export function srcsetFor(item: GridItem, base: string): string {
  return timelineVariants(item.width, item.height)
    .map((variant) => `${itemVariantUrl(item, variant.longEdge, base)} ${variant.width}w`)
    .join(", ");
}

/** Fallback `src`: the middle variant (when the photo has one, else the largest). */
export function srcFor(item: GridItem, base: string): string {
  const variants = timelineVariants(item.width, item.height);
  const chosen =
    variants.find((variant) => variant.longEdge === GRID_FALLBACK_EDGE) ?? variants.at(-1);
  return itemVariantUrl(item, chosen?.longEdge ?? GRID_FALLBACK_EDGE, base);
}

export function renderItem(item: GridItem, options: ItemOptions = {}): string {
  const {
    scale = "medium",
    gap,
    rail,
    eager = false,
    base = mediaBase(),
    contextQuery = "",
    hrefBase = "",
  } = options;
  const ratio = aspectRatio(item);
  const loading = eager ? 'loading="eager" fetchpriority="high"' : 'loading="lazy"';
  const alt = resolveAlt(item);
  // A video: the sprite the pointer scrubs through (`scripts/grid-scrub.ts`), the name with "video" and the badge.
  const video =
    item.duration === undefined
      ? { attributes: "", badge: "" }
      : {
          attributes:
            ` data-sprite="${escapeHtml(spriteUrl(item, base))}"` +
            ` aria-label="${escapeHtml(videoName(alt, item.duration))}"`,
          badge: renderBadge(item.duration),
        };
  return (
    `<a class="tl-item" href="${escapeHtml(photoHref(item.id, contextQuery, hrefBase))}" data-id="${escapeHtml(item.id)}"${video.attributes} ` +
    `style="--ar:${ratio.toFixed(4)};--bg:#${item.color}">` +
    `<img src="${escapeHtml(srcFor(item, base))}" srcset="${escapeHtml(srcsetFor(item, base))}" ` +
    `sizes="${escapeHtml(sizesFor(scale, ratio, gap, rail))}" width="${item.width}" height="${item.height}" ` +
    `alt="${escapeHtml(alt)}" ${loading} decoding="async">` +
    `${video.badge}</a>`
  );
}

/** A justified grid of rendered items; used by every month and by the album page. */
export function renderGrid(itemsHtml: string): string {
  return `<div class="tl-grid">${itemsHtml}</div>`;
}

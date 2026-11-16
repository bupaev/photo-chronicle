import { mediaBase, mediaUrl, timelineVariants, variantPath } from "@/lib/media";
import type { GridScale } from "@/lib/preferences-config";
import { formatMonth } from "./dates";
import { aspectRatio, resolveAlt, type TimelineItem } from "./item";
import { sizesFor, type RailMode } from "./sizes";

/**
 * The only place that writes timeline markup. The Astro page inserts the result with `set:html`
 * and the client loader appends it, so server and client items are identical.
 */

const ESCAPES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (char) => ESCAPES[char] ?? char);
}

export type ItemOptions = {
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
};

/** The canonical photo URL; `contextQuery` (`?in=album:…`, see `lib/photo/context.ts`) is optional. */
export function photoHref(id: string, contextQuery = ""): string {
  return `/photo/${encodeURIComponent(id)}/${contextQuery}`;
}

/** `srcset` of the 400/800/1600 variants with their real pixel widths. */
export function srcsetFor(item: TimelineItem, base: string): string {
  const year = item.takenAt.slice(0, 4);
  return timelineVariants(item.width, item.height)
    .map(
      (variant) =>
        `${mediaUrl(variantPath(year, item.id, variant.longEdge, item.hash8), base)} ${variant.width}w`,
    )
    .join(", ");
}

/** Fallback `src`: the middle variant (800 when the photo has one, else the largest). */
export function srcFor(item: TimelineItem, base: string): string {
  const variants = timelineVariants(item.width, item.height);
  const chosen = variants.find((variant) => variant.longEdge === 800) ?? variants.at(-1);
  const year = item.takenAt.slice(0, 4);
  return mediaUrl(variantPath(year, item.id, chosen?.longEdge ?? 800, item.hash8), base);
}

export function renderItem(item: TimelineItem, options: ItemOptions = {}): string {
  const {
    scale = "medium",
    gap,
    rail,
    eager = false,
    base = mediaBase(),
    contextQuery = "",
  } = options;
  const ratio = aspectRatio(item);
  const loading = eager ? 'loading="eager" fetchpriority="high"' : 'loading="lazy"';
  return (
    `<a class="tl-item" href="${escapeHtml(photoHref(item.id, contextQuery))}" data-id="${escapeHtml(item.id)}" ` +
    `style="--ar:${ratio.toFixed(4)};--bg:#${item.color}">` +
    `<img src="${escapeHtml(srcFor(item, base))}" srcset="${escapeHtml(srcsetFor(item, base))}" ` +
    `sizes="${escapeHtml(sizesFor(scale, ratio, gap, rail))}" width="${item.width}" height="${item.height}" ` +
    `alt="${escapeHtml(resolveAlt(item))}" ${loading} decoding="async">` +
    `</a>`
  );
}

/** A justified grid of rendered items; used by every month and by the album page. */
export function renderGrid(itemsHtml: string): string {
  return `<div class="tl-grid">${itemsHtml}</div>`;
}

/** One month: a heading (hidden when grouping is off) and its grid. */
export function renderMonth(key: string, itemsHtml: string): string {
  return (
    `<section class="tl-month" data-month="${escapeHtml(key)}">` +
    `<h2 class="tl-heading">${escapeHtml(formatMonth(key))}</h2>` +
    renderGrid(itemsHtml) +
    `</section>`
  );
}

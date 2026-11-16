import {
  mediaBase,
  mediaUrl,
  timelineVariants,
  variantPath,
  avifLongEdges,
  variantSize,
} from "@/lib/media";
import { aspectRatio, resolveAlt, type TimelineItem } from "@/lib/grid/item";
import { photoSizes } from "./sizes";
import { escapeHtml } from "@/lib/html";
import { photoHref } from "@/lib/photo/href";

/**
 * Filmstrip and image warming from the compact `TimelineItem`, so the server (timeline order) and
 * the browser (album, story and search order) draw the same thing.
 */

/** Longest edge of an AVIF variant that the photo page may reference in `srcset`. */
const MAX_SRCSET_EDGE = 2560;
/** Mobile shows two photos on each side; the outer ones are hidden by CSS. */
const MOBILE_RADIUS = 2;
/** Filmstrip photos on each side. */
export const STRIP_RADIUS = 3;

export type StripEntry = { item: TimelineItem; offset: number };

const yearOf = (item: TimelineItem): string => item.takenAt.slice(0, 4);

/** Filmstrip thumbnail: the smallest timeline variant (400 px, or the photo's own size). */
export function stripThumbnail(
  item: TimelineItem,
  base: string = mediaBase(),
): { url: string; width: number; height: number } {
  const edge = timelineVariants(item.width, item.height)[0]?.longEdge ?? 400;
  const size = variantSize(item.width, item.height, edge);
  return {
    url: mediaUrl(variantPath(yearOf(item), item.id, edge, item.hash8), base),
    ...size,
  };
}

/** `srcset` of the photo page image (up to 2560 px), identical to what the photo's own page uses. */
export function photoPageSrcset(item: TimelineItem, base: string = mediaBase()): string {
  const all = avifLongEdges(item.width, item.height);
  const usable = all.filter((edge) => edge <= MAX_SRCSET_EDGE);
  const edges = usable.length > 0 ? usable : all.slice(0, 1);
  return edges
    .map((edge) => {
      const { width } = variantSize(item.width, item.height, edge);
      return `${mediaUrl(variantPath(yearOf(item), item.id, edge, item.hash8), base)} ${width}w`;
    })
    .join(", ");
}

/** What the warming code needs to fetch a neighbour: its `srcset` and `sizes`. */
export type WarmTarget = { srcset: string; sizes: string };

export function warmTarget(item: TimelineItem, base: string = mediaBase()): WarmTarget {
  return {
    srcset: photoPageSrcset(item, base),
    sizes: photoSizes(aspectRatio(item), false),
  };
}

/** Thumbnails share one height; these are the sums of aspect ratios and gaps that fit them in a row. */
export function stripMetrics(entries: readonly StripEntry[]): {
  sum: number;
  sumMobile: number;
  gaps: number;
  gapsMobile: number;
} {
  const sum = entries.reduce((total, entry) => total + aspectRatio(entry.item), 0);
  const sumMobile = entries
    .filter((entry) => Math.abs(entry.offset) <= MOBILE_RADIUS)
    .reduce((total, entry) => total + aspectRatio(entry.item), 0);
  return {
    sum,
    sumMobile,
    gaps: Math.max(entries.length - 1, 0),
    gapsMobile: Math.max(Math.min(entries.length, 2 * MOBILE_RADIUS + 1) - 1, 0),
  };
}

/** The `style` value for the filmstrip `nav` (custom properties of `stripMetrics`). */
export function stripStyle(entries: readonly StripEntry[]): string {
  const { sum, sumMobile, gaps, gapsMobile } = stripMetrics(entries);
  return `--sum:${sum.toFixed(4)};--sum-mobile:${sumMobile.toFixed(4)};--gaps:${gaps};--gaps-mobile:${gapsMobile}`;
}

/** The `<li>` elements of the filmstrip; links keep the `contextQuery` (`?in=…` or ""). */
export function renderStripItems(
  entries: readonly StripEntry[],
  contextQuery: string,
  base: string = mediaBase(),
): string {
  return entries
    .map(({ item, offset }) => {
      const thumb = stripThumbnail(item, base);
      const image =
        `<img src="${escapeHtml(thumb.url)}" width="${thumb.width}" height="${thumb.height}" ` +
        `alt="${escapeHtml(resolveAlt(item))}" decoding="async" fetchpriority="low">`;
      const thumbnail =
        offset === 0
          ? `<span class="thumb current" aria-current="page">${image}</span>`
          : `<a class="thumb" href="${escapeHtml(photoHref(item.id, contextQuery))}">${image}</a>`;
      return `<li data-offset="${offset}">${thumbnail}</li>`;
    })
    .join("");
}

import { itemVariantUrl, mediaBase, thumbnailSize, thumbnailUrl } from "@/lib/media";
import { photoPageEdges, scaleToLongEdge } from "@/lib/media-spec";
import { aspectRatio, resolveAlt, type GridItem } from "@/lib/grid/item";
import { photoSizes } from "./sizes";
import { escapeHtml } from "@/lib/html";
import { photoHref } from "@/lib/photo/href";
import { renderBadge, videoName } from "@/lib/grid/video";

/**
 * Filmstrip and image warming from the compact `GridItem`, so the server (timeline order) and
 * the browser (album, story and search order) draw the same thing.
 */

/** Thumbnails in the filmstrip on tablet and desktop. */
export const STRIP_CAPACITY = 7;
/** Thumbnails in the filmstrip on mobile (`mixins.mobile`). */
export const STRIP_CAPACITY_MOBILE = 5;

type StripEntry = { item: GridItem; current: boolean };

/** The filmstrip of both layouts; the page paging depends on the capacity, so each has its own. */
export type Strips = { desktop: StripEntry[]; mobile: StripEntry[] };

/** The page of the filmstrip that shows photo `currentIndex` of a sequence. */
type StripPage = {
  /** Index in the sequence of the first thumbnail. */
  start: number;
  /** Indices in the sequence of the thumbnails, in order. */
  indices: number[];
  /** Slot of the current photo within `indices`; -1 when the sequence has no such photo. */
  currentSlot: number;
};

/**
 * The filmstrip is fixed: a sequence that fits shows all of it, always the same; a longer one
 * is cut into pages of `capacity` photos aligned to multiples of `capacity`, and only the
 * outline of the current photo moves through the page. The last page ends at the last photo, so
 * it is always full (it then starts earlier than its multiple and shares photos with the one
 * before). Never centred on the current photo, never duplicates.
 */
export function stripPage(
  sequenceLength: number,
  currentIndex: number,
  capacity: number,
): StripPage {
  const size = Math.max(Math.floor(capacity), 1);
  if (sequenceLength <= 0 || currentIndex < 0 || currentIndex >= sequenceLength) {
    return { start: 0, indices: [], currentSlot: -1 };
  }
  const shown = Math.min(sequenceLength, size);
  const aligned = Math.floor(currentIndex / size) * size;
  const start = Math.min(aligned, sequenceLength - shown);
  return {
    start,
    indices: Array.from({ length: shown }, (_, slot) => start + slot),
    currentSlot: currentIndex - start,
  };
}

/** `stripPage` applied to the items: each with whether it is the current photo. */
export function stripWindow<T>(
  items: readonly T[],
  currentIndex: number,
  capacity: number,
): { item: T; current: boolean }[] {
  const { indices, currentSlot } = stripPage(items.length, currentIndex, capacity);
  return indices.flatMap((index, slot) => {
    const item = items[index];
    return item === undefined ? [] : [{ item, current: slot === currentSlot }];
  });
}

/** Filmstrip thumbnail: the smallest grid variant (or the photo's own size). */
export function stripThumbnail(
  item: GridItem,
  base: string = mediaBase(),
): { url: string; width: number; height: number } {
  return { url: thumbnailUrl(item, base), ...thumbnailSize(item) };
}

/** `srcset` of the photo page image, identical to what the photo's own page uses. */
export function photoPageSrcset(item: GridItem, base: string = mediaBase()): string {
  return photoPageEdges(item.width, item.height)
    .map((edge) => {
      const { width } = scaleToLongEdge(item.width, item.height, edge);
      return `${itemVariantUrl(item, edge, base)} ${width}w`;
    })
    .join(", ");
}

/** What it takes to show a neighbour beside the photo: its shape, a stand-in, and the image itself. */
export type WarmTarget = {
  srcset: string;
  sizes: string;
  /** The smallest variant, most often already loaded by the filmstrip. */
  thumb: string;
  /** Six hex digits, without `#`. */
  color: string;
  width: number;
  height: number;
};
export type WarmTargets = Record<"previous" | "next", WarmTarget | null>;

export function warmTarget(item: GridItem, base: string = mediaBase()): WarmTarget {
  return {
    srcset: photoPageSrcset(item, base),
    sizes: photoSizes(aspectRatio(item), false),
    thumb: thumbnailUrl(item, base),
    color: item.color,
    width: item.width,
    height: item.height,
  };
}

/** Thumbnails share one height; these are the sum of aspect ratios and the gaps that fit them in a row. */
export function stripMetrics(entries: readonly StripEntry[]): {
  sum: number;
  gaps: number;
} {
  const sum = entries.reduce((total, entry) => total + aspectRatio(entry.item), 0);
  return { sum, gaps: Math.max(entries.length - 1, 0) };
}

/** The `style` value for the filmstrip `nav` (custom properties of `stripMetrics`). */
export function stripStyle(strips: Strips): string {
  const desktop = stripMetrics(strips.desktop);
  const mobile = stripMetrics(strips.mobile);
  return (
    `--sum:${desktop.sum.toFixed(4)};--sum-mobile:${mobile.sum.toFixed(4)};` +
    `--gaps:${desktop.gaps};--gaps-mobile:${mobile.gaps}`
  );
}

/**
 * The `<li>` elements of one strip; links keep the `contextQuery` (`?in=…` or ""). The thumbnails are
 * neither lazy nor decoded later: Safari would leave them out of the first frame, a blink at every step.
 */
export function renderStripItems(
  entries: readonly StripEntry[],
  contextQuery: string,
  base: string = mediaBase(),
  hrefBase = "",
): string {
  return entries
    .map(({ item, current }) => {
      const thumb = stripThumbnail(item, base);
      const image =
        `<img src="${escapeHtml(thumb.url)}" width="${thumb.width}" height="${thumb.height}" ` +
        `alt="${escapeHtml(resolveAlt(item))}" decoding="sync" fetchpriority="low">`;
      const badge = item.duration === undefined ? "" : renderBadge(item.duration);
      const name =
        item.duration === undefined
          ? ""
          : ` aria-label="${escapeHtml(videoName(resolveAlt(item), item.duration))}"`;
      const thumbnail = current
        ? `<span class="thumb current" aria-current="page">${image}${badge}</span>`
        : `<a class="thumb" href="${escapeHtml(photoHref(item.id, contextQuery, hrefBase))}"${name}>${image}${badge}</a>`;
      return `<li>${thumbnail}</li>`;
    })
    .join("");
}

/**
 * Both lists of the filmstrip; CSS shows the one of the viewport (`mixins.mobile`), so there is
 * no layout shift and no script is needed. Both lists show mostly the same small images.
 */
export function renderStripLists(
  strips: Strips,
  contextQuery: string,
  base: string = mediaBase(),
  hrefBase = "",
): string {
  return (
    `<ul data-strip="desktop">${renderStripItems(strips.desktop, contextQuery, base, hrefBase)}</ul>` +
    `<ul data-strip="mobile">${renderStripItems(strips.mobile, contextQuery, base, hrefBase)}</ul>`
  );
}

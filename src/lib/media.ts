import type { GridItem } from "@/lib/grid/item";
import {
  gridEdges,
  scaleToLongEdge,
  spritePath,
  THUMBNAIL_EDGE,
  variantPath,
} from "@/lib/media-spec";

const DEFAULT_MEDIA_BASE = "/media";

/** The fields of a photo that name its media files. */
type MediaItem = Pick<GridItem, "id" | "width" | "height" | "hash8" | "takenAt" | "dir">;

/** Base URL of the media folder without a trailing slash (`PUBLIC_MEDIA_BASE`, default `/media`). */
export function mediaBase(raw: unknown = import.meta.env["PUBLIC_MEDIA_BASE"]): string {
  if (typeof raw !== "string" || raw.trim() === "") return DEFAULT_MEDIA_BASE;
  return raw.trim().replace(/\/+$/, "");
}

/** The one place that turns a pipeline media path (`2026/<id>.w400.<hash>.avif`) into a URL. */
export function mediaUrl(path: string, base: string = mediaBase()): string {
  return `${base}/${path.replace(/^\/+/, "")}`;
}

/** URL of the AVIF variant of `item` with the given long edge. */
export function itemVariantUrl(
  item: MediaItem,
  longEdge: number,
  base: string = mediaBase(),
): string {
  const path = variantPath(item.takenAt.slice(0, 4), item.id, longEdge, item.hash8);
  return mediaUrl(`${item.dir ?? ""}${path}`, base);
}

/** URL of a video's sprite, from the grid item alone: the sprite shares the poster's `hash8`. */
export function spriteUrl(item: MediaItem, base: string = mediaBase()): string {
  return mediaUrl(`${item.dir ?? ""}${spritePath(item.takenAt.slice(0, 4), item.id, item.hash8)}`, base);
}

/** The smallest variant of a photo (its own size when it is below the standard ones). */
function thumbnailEdge(item: MediaItem): number {
  return gridEdges(item.width, item.height)[0] ?? THUMBNAIL_EDGE;
}

/** URL of the thumbnail used by the filmstrip, the palette and the map. */
export function thumbnailUrl(item: MediaItem, base: string = mediaBase()): string {
  return itemVariantUrl(item, thumbnailEdge(item), base);
}

/** Pixel size of that thumbnail. */
export function thumbnailSize(item: MediaItem): { width: number; height: number } {
  return scaleToLongEdge(item.width, item.height, thumbnailEdge(item));
}

/** Variants for the grid `srcset`, with their real pixel widths. */
export function timelineVariants(
  width: number,
  height: number,
): { longEdge: number; width: number }[] {
  return gridEdges(width, height).map((longEdge) => ({
    longEdge,
    width: scaleToLongEdge(width, height, longEdge).width,
  }));
}

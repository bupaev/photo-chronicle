import type { TimelineItem } from "@/lib/timeline/item";
import { decodeYear, encodeTuple, type TimelineTuple } from "@/lib/timeline/tuples";

/**
 * `/data/context/album/<id>.json` and `/data/context/story/<id>.json`: the title and the photos
 * in the order the photo page steps through them, as the compact timeline tuples (enough to
 * draw filmstrip thumbnails and to warm the neighbours).
 */
export type ContextFile = { title: string; photos: TimelineTuple[] };

export type ContextSequence = { title: string; items: TimelineItem[] };

export function toContextFile(
  title: string,
  items: readonly TimelineItem[],
): ContextFile {
  return { title, photos: items.map(encodeTuple) };
}

/** Validates the file fetched by the browser; null when it is malformed. */
export function decodeContextFile(value: unknown): ContextSequence | null {
  if (typeof value !== "object" || value === null) return null;
  const title: unknown = "title" in value ? value.title : undefined;
  const photos: unknown = "photos" in value ? value.photos : undefined;
  if (typeof title !== "string" || !Array.isArray(photos)) return null;
  return { title, items: decodeYear(photos) };
}

import type { Photo } from "@/lib/schema";
import { formatCoordinates } from "@/lib/photo/format";

/** `Title / Place / 2026-09-10`: the heading of cards and of album and story pages. */
export function formatHeading(entry: {
  title: string;
  place?: string | undefined;
  date?: string | undefined;
}): string {
  return [entry.title, entry.place, entry.date]
    .filter((part) => part !== undefined && part !== "")
    .join(" / ");
}

export type CollectionKind = "album" | "story";

/** The public album or story a photo belongs to, as the photo page links to it. */
export type PhotoCollection = { kind: CollectionKind; title: string; href: string };

export function collectionHref(kind: CollectionKind, id: string): string {
  return `/${kind}/${encodeURIComponent(id)}/`;
}

export function listHref(kind: CollectionKind): string {
  return kind === "album" ? "/albums/" : "/stories/";
}

/** `12:04 / 43.6470° N, 51.1540° E` from a photo; parts the photo does not have are omitted. */
export function blockCaption(photo: Pick<Photo, "takenAt" | "gps">): string {
  const { time, coordinates } = blockCaptionParts(photo);
  return [time, coordinates].filter((part) => part !== "").join(" / ");
}

/** The two parts of the caption, each an empty string when the photo has none. */
export function blockCaptionParts(photo: Pick<Photo, "takenAt" | "gps">): {
  time: string;
  coordinates: string;
} {
  return {
    time: photo.takenAt.slice(11, 16),
    coordinates: photo.gps ? formatCoordinates(photo.gps) : "",
  };
}

const ENTITIES: Record<string, string> = {
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&#39;": "'",
};

/** Plain text of the sanitised HTML the pipeline emits, for meta descriptions. */
export function plainText(html: string): string {
  return html
    .replace(/<[^>]*>/g, " ")
    .replace(/&(?:amp|lt|gt|quot|#39);/g, (entity) => ENTITIES[entity] ?? entity)
    .replace(/\s+/g, " ")
    .trim();
}

/** Cuts text at a word boundary and adds an ellipsis when it was longer than `limit`. */
export function truncate(text: string, limit: number): string {
  if (text.length <= limit) return text;
  const cut = text.slice(0, limit).replace(/\s+\S*$/, "");
  return `${cut}…`;
}

const round = (value: number): number => Math.round(value * 100) / 100;

/**
 * `sizes` for a card in the album and story lists: one column on mobile, two with the compact
 * rail, three beside the wide rail; the column is capped at the 1400 px content width.
 */
export function cardSizes(): string {
  return [
    "(max-width: 768px) calc(100vw - 16px)",
    "(max-width: 1215px) calc((100vw - 148px) / 2)",
    "calc((min(100vw - 216px, 1352px) - 40px) / 3)",
  ].join(", ");
}

/**
 * `sizes` for a photo that takes `widthPercent` of a story row (the story column is at most
 * 1360 px wide and the viewport minus the rail and padding below that); full width on mobile.
 */
export function storyPhotoSizes(widthPercent: number): string {
  const share = round(widthPercent / 100);
  return ["(max-width: 768px) 100vw", `calc(min(100vw - 216px, 1360px) * ${share})`].join(
    ", ",
  );
}

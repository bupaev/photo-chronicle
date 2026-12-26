import type { Album, Photo, Story } from "@/lib/schema";
import { cardImage, type ImageAttributes } from "./cover";
import { collectionHref, tagHref, type CollectionKind } from "@/lib/collection/href";
import { formatHeading } from "@/lib/collection/headings";
import type { Tag } from "@/lib/collection/tags";

export type Card = {
  href: string;
  /** An album's title and place, or a tag. */
  heading: string;
  /** The date, or a tag's number of photos; separate so that it never breaks across lines. */
  detail: string;
  image: ImageAttributes;
};

/** Cards for the album and story lists, in the order given (newest first). */
export function toCards(
  kind: CollectionKind,
  entries: readonly (Album | Story)[],
  photoById: ReadonlyMap<string, Photo>,
): Card[] {
  return entries.flatMap((entry) => {
    const cover = photoById.get(entry.coverId);
    if (!cover) return [];
    return [
      {
        href: collectionHref(kind, entry.id),
        heading: formatHeading({ title: entry.title, place: entry.place }),
        detail: entry.date,
        image: cardImage(cover),
      },
    ];
  });
}

/** Cards for the tag list, in the order given (by name). */
export function toTagCards(tags: readonly Tag<Photo>[]): Card[] {
  return tags.map((tag) => ({
    href: tagHref(tag.id),
    heading: tag.name,
    detail: String(tag.photos.length),
    image: cardImage(tag.cover),
  }));
}

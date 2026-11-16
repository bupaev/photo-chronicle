import type { Album, Photo, Story } from "@/lib/schema";
import { cardImage, type ImageAttributes } from "./cover";
import { collectionHref, type CollectionKind } from "@/lib/collection/href";
import { formatHeading } from "@/lib/collection/headings";

export type Card = {
  href: string;
  /** Title and place; the date is separate so that it never breaks across lines. */
  heading: string;
  date: string;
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
        date: entry.date,
        image: cardImage(cover),
      },
    ];
  });
}

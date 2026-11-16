import type { Photo } from "@/lib/schema";
import { collectionHref, type PhotoCollection } from "@/lib/collection/href";

/** The public album or story a photo belongs to, if any. */
export function collectionOf(
  photo: Pick<Photo, "albumId" | "storyId">,
  albumTitles: ReadonlyMap<string, string>,
  storyTitles: ReadonlyMap<string, string>,
): PhotoCollection | undefined {
  const albumTitle = photo.albumId === null ? undefined : albumTitles.get(photo.albumId);
  if (photo.albumId !== null && albumTitle !== undefined) {
    return {
      kind: "album",
      title: albumTitle,
      href: collectionHref("album", photo.albumId),
    };
  }
  const storyTitle =
    photo.storyId === undefined ? undefined : storyTitles.get(photo.storyId);
  if (photo.storyId !== undefined && storyTitle !== undefined) {
    return {
      kind: "story",
      title: storyTitle,
      href: collectionHref("story", photo.storyId),
    };
  }
  return undefined;
}

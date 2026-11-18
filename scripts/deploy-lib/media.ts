/**
 * Media that changes side (docs/publishing.md, "Deleting: privacy first"). The pipeline moves a file
 * between `.chronicle/media/` and `.chronicle/media-private/` when a photo's visibility changes, with
 * the same name and the same `<year>/<file>` path (the name carries `hash8`). On the server that is a
 * rename, not a second upload; a file that only left the private side waits for the retention period.
 * Pure: `scripts/deploy.ts` reads the files.
 */

/** `<year>/<name>.w<edge>.<hash8>.avif|jpg`: the only paths a move or a private-media removal may name. */
export const MEDIA_REL = /^\d{4}\/[^/\0\r\n"\\]+\.w\d+\.[0-9a-f]{8}\.(?:avif|jpg)$/;

type MediaChanges = {
  /** Was public, is private now: relative paths (`2026/a.w1.x.avif`). The move is the privacy deletion of the public copy. */
  toPrivate: string[];
  /** Was private, is public now. */
  toPublic: string[];
  /** Private files that are no longer local and were not moved: `media-private/<rel>`, waiting for the retention period. */
  privateLater: string[];
};

/**
 * @param previousPublic the paths of the last recorded public manifest (`media/<rel>`, pages ...)
 * @param currentPublic  the same for the tree about to be published
 * @param previousPrivate the private files recorded after the last deploy (`<rel>`), or null when none is recorded yet
 * @param currentPrivate  what `.chronicle/media-private/` holds now
 */
export function planMedia(
  previousPublic: ReadonlySet<string>,
  currentPublic: ReadonlySet<string>,
  previousPrivate: ReadonlySet<string> | null,
  currentPrivate: ReadonlySet<string>,
): MediaChanges {
  const toPrivate = [...currentPrivate]
    .filter((rel) => MEDIA_REL.test(rel) && previousPublic.has(`media/${rel}`) && !currentPublic.has(`media/${rel}`) && !(previousPrivate?.has(rel) ?? false))
    .sort();
  const toPublic = [...(previousPrivate ?? [])]
    .filter((rel) => MEDIA_REL.test(rel) && !currentPrivate.has(rel) && currentPublic.has(`media/${rel}`) && !previousPublic.has(`media/${rel}`))
    .sort();
  const moved = new Set(toPublic);
  const privateLater = [...(previousPrivate ?? [])]
    .filter((rel) => MEDIA_REL.test(rel) && !currentPrivate.has(rel) && !moved.has(rel))
    .map((rel) => `media-private/${rel}`)
    .sort();
  return { toPrivate, toPublic, privateLater };
}

/**
 * Media files the index publishes (public and unlisted photos, every variant) that are not in the tree about
 * to be published. With such a gap `pnpm deploy` stops: the plan would take the missing files of a photo that
 * is still published for superseded ones and queue them for removal.
 */
export function missingPublicMedia(
  photos: readonly { visibility: string; variants: { avif: readonly { path: string }[]; jpeg: { path: string } } }[],
  treeFiles: ReadonlySet<string>,
): string[] {
  return photos
    .filter((photo) => photo.visibility !== "private")
    .flatMap((photo) => [...photo.variants.avif, photo.variants.jpeg].map((variant) => `media/${variant.path}`))
    .filter((path) => !treeFiles.has(path));
}

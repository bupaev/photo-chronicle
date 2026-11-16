export type CollectionKind = "album" | "story";

/** The public album or story a photo belongs to, as the photo page links to it. */
export type PhotoCollection = { kind: CollectionKind; title: string; href: string };

export function collectionHref(kind: CollectionKind, id: string): string {
  return `/${kind}/${encodeURIComponent(id)}/`;
}

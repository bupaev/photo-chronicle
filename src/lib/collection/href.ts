export type CollectionKind = "album" | "story";

/** The public album or story a photo belongs to, as the photo page links to it. */
export type PhotoCollection = { kind: CollectionKind; title: string; href: string };

/** The path of an unlisted section (`/u/<slug>`, no trailing slash): its page is `<base>/`, its photos `<base>/photo/<id>/`. */
export function sectionBase(slug: string): string {
  return `/u/${slug}`;
}

export function tagHref(id: string): string {
  return `/tag/${encodeURIComponent(id)}/`;
}

export function collectionHref(kind: CollectionKind, id: string): string {
  return `/${kind}/${encodeURIComponent(id)}/`;
}

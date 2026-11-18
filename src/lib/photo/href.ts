/**
 * The canonical photo URL; `contextQuery` (`?in=album:…`, see `lib/photo/context.ts`) is optional.
 * `base` is the section the page belongs to (`/u/<slug>`, see `lib/collection/href.ts`); empty on
 * the public site.
 */
export function photoHref(id: string, contextQuery = "", base = ""): string {
  return `${base}/photo/${encodeURIComponent(id)}/${contextQuery}`;
}

/** The canonical photo URL; `contextQuery` (`?in=album:…`, see `lib/photo/context.ts`) is optional. */
export function photoHref(id: string, contextQuery = ""): string {
  return `/photo/${encodeURIComponent(id)}/${contextQuery}`;
}

/**
 * Where media may be hosted. `PUBLIC_MEDIA_BASE` can point to another origin (a CDN) for the public
 * photos, but private and unlisted media are served by the site itself: private files only by the
 * login gate, unlisted ones by the host under the secret address. A build that has any of them and
 * a media base on another origin would send those files' URLs, and the visitor's requests, elsewhere:
 * it fails instead.
 */

/** An absolute (`https://cdn…`) or protocol-relative (`//cdn…`) base is another origin. */
export function isCrossOriginBase(base: string): boolean {
  return /^(?:[a-z][a-z0-9+.-]*:)?\/\//i.test(base.trim());
}

export function assertSameOriginMedia(base: string, hasProtectedMedia: boolean): void {
  if (hasProtectedMedia && isCrossOriginBase(base)) {
    throw new Error(
      "PUBLIC_MEDIA_BASE points to another origin, but this build has private or unlisted photos, whose media must be served by this site (same origin). Use a path such as /media, or host only public photos elsewhere.",
    );
  }
}

/** The production site's origin: what the build uses unless `CHRONICLE_SITE_URL` names another. */
export const DEFAULT_SITE_URL = "https://photo.paulbu.com";

/** `https://` and a lowercase host (labels of letters, digits and inner hyphens), an optional port; nothing else. */
const HTTPS_ORIGIN = /^https:\/\/[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*(?::[0-9]{1,5})?$/;

/**
 * The site's absolute origin from `CHRONICLE_SITE_URL`: unset or blank gives the production site;
 * anything else must be an https origin with no path, query, fragment, credentials or trailing slash.
 * A wrong value fails the build: a quietly corrected one would put the wrong host in every canonical URL.
 */
export function parseSiteUrl(raw: string | undefined): string {
  const value = raw?.trim();
  if (!value) return DEFAULT_SITE_URL;
  if (!HTTPS_ORIGIN.test(value) || Number(value.split(":")[2] ?? 0) > 65535) {
    throw new Error(
      `CHRONICLE_SITE_URL must be an absolute https origin such as https://demo.example.com (lowercase host, no path, no trailing slash); got "${value}".`,
    );
  }
  return value;
}

/**
 * Whether this is a demo or staging deployment that search engines must not index: only `1` turns it
 * on, unset or blank leaves it off, and any other value fails the build (so "true" or "0" cannot
 * quietly publish an indexable demo).
 */
export function parseNoindex(raw: string | undefined): boolean {
  const value = raw?.trim();
  if (!value) return false;
  if (value !== "1") throw new Error(`CHRONICLE_NOINDEX must be 1 or unset; got "${value}".`);
  return true;
}

/** The build's site origin, from the process environment. */
export function siteUrl(): string {
  return parseSiteUrl(process.env["CHRONICLE_SITE_URL"]);
}

/** Whether the build is a noindex deployment, from the process environment. */
export function noindexDeployment(): boolean {
  return parseNoindex(process.env["CHRONICLE_NOINDEX"]);
}

/** The body of robots.txt: the normal one points to the sitemap; a noindex deployment disallows everything. */
export function robotsTxt(site: string, noindex: boolean): string {
  if (noindex) return "User-agent: *\nDisallow: /\n";
  return `User-agent: *\n\nSitemap: ${site}/sitemap-index.xml\n`;
}

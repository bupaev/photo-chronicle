import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseEnv } from "node:util";

/** The production site's origin: what the build uses unless `CHRONICLE_SITE_URL` names another. */
export const DEFAULT_SITE_URL = "https://photos.paulbu.com";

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

/** The `.env` files of the working directory (or `CHRONICLE_ENV_DIR`): looked at only to refuse a retired key. */
function retiredKeyInFiles(): boolean {
  const dir = process.env["CHRONICLE_ENV_DIR"]?.trim() || process.cwd();
  return [".env", ".env.production"].some((name) => {
    try {
      return parseEnv(readFileSync(resolve(dir, name), "utf8"))["CHRONICLE_SITE_ORIGIN"] !== undefined;
    } catch {
      return false; // no such file
    }
  });
}

/**
 * The site's origin, the ONE setting for it: the build (canonical URLs, sitemap), the gate's Origin check
 * (`pnpm gate:config`), the links `pnpm share` prints and `pnpm deploy` all take it from here. It comes from the
 * PROCESS environment only: `pnpm run deploy` and `pnpm gate:config` start with `.env.production` loaded on top
 * of `.env`; a plain `pnpm build` or `astro dev` is local, has neither, and gets the default. The old
 * `CHRONICLE_SITE_ORIGIN` is refused, in the environment or in either file, so that a stale value never quietly
 * goes on working next to the new one.
 */
export function siteUrl(): string {
  if (process.env["CHRONICLE_SITE_ORIGIN"] !== undefined || retiredKeyInFiles()) {
    throw new Error("CHRONICLE_SITE_ORIGIN is no longer used; keep only CHRONICLE_SITE_URL.");
  }
  return parseSiteUrl(process.env["CHRONICLE_SITE_URL"]);
}

/** Whether the build is a noindex deployment. */
export function noindexDeployment(): boolean {
  return parseNoindex(process.env["CHRONICLE_NOINDEX"]);
}

/** The body of robots.txt: the normal one points to the sitemap; a noindex deployment disallows everything. */
export function robotsTxt(site: string, noindex: boolean): string {
  if (noindex) return "User-agent: *\nDisallow: /\n";
  return `User-agent: *\n\nSitemap: ${site}/sitemap-index.xml\n`;
}

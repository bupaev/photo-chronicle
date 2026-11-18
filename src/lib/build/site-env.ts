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

/**
 * The value of one of the two deployment variables: the process environment first, then the `.env` of
 * `CHRONICLE_ENV_DIR` (the e2e run points it at an empty folder) or of the working directory, the way
 * `chronicle-paths.ts` finds its own settings, so that `pnpm build` and `astro dev` agree with
 * `pnpm deploy` about the site. Only these two names are taken from the file.
 */
function envFile(): Record<string, string | undefined> {
  try {
    const dir = process.env["CHRONICLE_ENV_DIR"]?.trim() || process.cwd();
    return parseEnv(readFileSync(resolve(dir, ".env"), "utf8"));
  } catch {
    return {}; // no .env file
  }
}

function deploymentSetting(name: "CHRONICLE_SITE_URL" | "CHRONICLE_NOINDEX"): string | undefined {
  return process.env[name] ?? envFile()[name];
}

/**
 * The site's origin, the ONE setting for it: the build (canonical URLs, sitemap), the gate's Origin check
 * (`pnpm gate:config`), the links `pnpm share` prints and `pnpm deploy` all take it from here. The old
 * `CHRONICLE_SITE_ORIGIN` is refused, in the environment or in the `.env`, so that a stale value never
 * quietly goes on working next to the new one.
 */
export function siteUrl(): string {
  if (process.env["CHRONICLE_SITE_ORIGIN"] !== undefined || envFile()["CHRONICLE_SITE_ORIGIN"] !== undefined) {
    throw new Error("CHRONICLE_SITE_ORIGIN is no longer used; keep only CHRONICLE_SITE_URL.");
  }
  return parseSiteUrl(deploymentSetting("CHRONICLE_SITE_URL"));
}

/** Whether the build is a noindex deployment. */
export function noindexDeployment(): boolean {
  return parseNoindex(deploymentSetting("CHRONICLE_NOINDEX"));
}

/** The body of robots.txt: the normal one points to the sitemap; a noindex deployment disallows everything. */
export function robotsTxt(site: string, noindex: boolean): string {
  if (noindex) return "User-agent: *\nDisallow: /\n";
  return `User-agent: *\n\nSitemap: ${site}/sitemap-index.xml\n`;
}

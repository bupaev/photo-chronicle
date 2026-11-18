/**
 * The two environment files (docs/publishing.md, "The two env files"): `.env` is for local development
 * only, `.env.production` holds everything about the live site. `pnpm run deploy` and `pnpm gate:config`
 * are started with both (`.env` first, `.env.production` on top) and refuse to run without the second.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parseEnv } from "node:util";
export { PRODUCTION_KEYS } from "../../src/lib/build/production-keys.ts";

const FILE = ".env.production";

/** The keys `.env.production` defines. @throws when the file is missing, or does not say which site this is. */
export function requireProductionEnv(cwd = process.cwd()): string[] {
  const path = join(cwd, FILE);
  if (!existsSync(path)) {
    throw new Error(`${FILE} is missing. It holds the settings of the live site (the site URL, the session secret, the FTP host ...); copy .env.production.example and fill it in (docs/publishing.md, "The two env files").`);
  }
  const keys = Object.keys(parseEnv(readFileSync(path, "utf8")));
  if (!keys.includes("CHRONICLE_SITE_URL")) {
    throw new Error(`${FILE} has no CHRONICLE_SITE_URL: a deploy must name the site it is for, not fall back to a default.`);
  }
  return keys;
}

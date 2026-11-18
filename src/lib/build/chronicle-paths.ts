import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseEnv } from "node:util";
import { PRODUCTION_KEYS } from "./production-keys.ts";

/**
 * Node-only. Absolute path of the pipeline output folder (`CHRONICLE_OUT_DIR`, default
 * `.chronicle`). `.env` is read here because `astro dev` does not pass it to the process
 * the way `pnpm pipeline` does; variables that are already set win. `.env` is for local development, so the
 * keys of the live site (`PRODUCTION_KEYS`: the site URL, noindex, the session secret, the FTP settings ...) are
 * never taken from it, whatever it says: a local build must not turn into a production one.
 */
export function loadLocalEnv(cwd: string = process.cwd()): void {
  let text: string;
  try {
    text = readFileSync(resolve(cwd, ".env"), "utf8");
  } catch {
    return; // No .env file: the defaults apply.
  }
  for (const [key, value] of Object.entries(parseEnv(text))) {
    if (PRODUCTION_KEYS.includes(key) || process.env[key] !== undefined || value === undefined) continue;
    process.env[key] = value;
  }
}

function chronicleOutDir(cwd: string = process.cwd()): string {
  if (process.env["CHRONICLE_OUT_DIR"] === undefined) loadLocalEnv(cwd);
  return resolve(cwd, process.env["CHRONICLE_OUT_DIR"]?.trim() || ".chronicle");
}

export function chronicleIndexPath(cwd?: string): string {
  return resolve(chronicleOutDir(cwd), "index.json");
}

export function chronicleMediaDir(cwd?: string): string {
  return resolve(chronicleOutDir(cwd), "media");
}

/** The separate root of private media (`media-private/`), served in the local full preview only. */
export function chroniclePrivateMediaDir(cwd?: string): string {
  return resolve(chronicleOutDir(cwd), "media-private");
}

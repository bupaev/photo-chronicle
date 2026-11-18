import { resolve } from "node:path";

/**
 * Node-only. Absolute path of the pipeline output folder (`CHRONICLE_OUT_DIR`, default
 * `.chronicle`). `.env` is read here because `astro dev` does not pass it to the process
 * the way `pnpm pipeline` does; variables that are already set win.
 */
function chronicleOutDir(cwd: string = process.cwd()): string {
  if (process.env["CHRONICLE_OUT_DIR"] === undefined) {
    try {
      process.loadEnvFile(resolve(cwd, ".env"));
    } catch {
      // No .env file: fall back to the default below.
    }
  }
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

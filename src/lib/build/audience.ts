import { realpathSync } from "node:fs";
import { basename, resolve } from "node:path";
import type { Audience } from "@/lib/audience";

/** The folder of the public build (`pnpm build`), the one that is uploaded to the public docroot. */
const PUBLIC_OUT_DIR = "dist";

/**
 * Node-only. Whether a full build may write into `outDir`.
 *
 * A full build contains the private photos' pages and data. Uploading it as the public site would
 * be the worst possible mistake, so the one place it must never end up, `dist/`, is refused, and
 * so is a folder whose name does not say what it is (`dist-full`, `.dist-e2e-full`): a typo or a
 * stray `CHRONICLE_DIST_DIR=dist/` can then not turn into a leak. The run must also name the folder
 * explicitly (an unset variable means Astro's default, which is `dist/`).
 *
 * Both paths are resolved (and their symlinks followed when they exist) so `./dist`, `dist/` or a
 * link to `dist` are all recognised.
 */
export function assertFullBuildOutDir(outDir: string | undefined, cwd: string = process.cwd()): void {
  const refuse = (reason: string): never => {
    throw new Error(
      `CHRONICLE_AUDIENCE=full builds everything, private photos included, so it may only write into a folder of its own (pnpm build:full → dist-full): ${reason}.`,
    );
  };
  if (outDir === undefined || outDir.trim() === "") {
    refuse("CHRONICLE_DIST_DIR is not set, so the output would go to dist/, the public site");
  }
  const target = canonical(resolve(cwd, outDir ?? ""));
  if (target === canonical(resolve(cwd, PUBLIC_OUT_DIR))) {
    refuse(`the output folder is the public one (${PUBLIC_OUT_DIR}/)`);
  }
  if (!basename(target).toLowerCase().includes("full")) {
    refuse(`the output folder "${basename(target)}" must have "full" in its name`);
  }
}

/** The path with symlinks resolved when it exists; as given otherwise. */
function canonical(path: string): string {
  try {
    return realpathSync(path);
  } catch {
    return path;
  }
}

/**
 * Which audience this run builds for: `CHRONICLE_AUDIENCE` unset or `public` is the public site;
 * `full` shows private photos too, in `astro dev` (so the owner can check them locally) or in
 * `pnpm build:full` into a folder of its own (`assertFullBuildOutDir`), which is deployed behind
 * the login gate and never as the public site. Any other value is an error.
 */
export function resolveAudience(
  value: string | undefined,
  dev: boolean,
  outDir?: string,
): Audience {
  const requested = value?.trim().toLowerCase() ?? "";
  if (requested === "" || requested === "public") return "public";
  if (requested === "full") {
    if (!dev) assertFullBuildOutDir(outDir);
    return "full";
  }
  throw new Error(`CHRONICLE_AUDIENCE must be "public" or "full", got "${value}".`);
}

/** The audience of the running process (`astro dev` or `astro build`). */
export function currentAudience(dev: boolean): Audience {
  return resolveAudience(process.env["CHRONICLE_AUDIENCE"], dev, process.env["CHRONICLE_DIST_DIR"]);
}

/** A build (not the dev server) of the full audience: the site behind the login gate. */
export function isFullBuild(dev: boolean): boolean {
  return !dev && currentAudience(dev) === "full";
}

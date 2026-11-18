import { lstatSync, realpathSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import type { Audience } from "@/lib/audience";
import { chronicleMediaDir } from "./chronicle-paths";

/** The folder of the public build (`pnpm build`), the one that is uploaded to the public docroot. */
const PUBLIC_OUT_DIR = "dist";

/** The one folder a full build may be written to, unless `CHRONICLE_FULL_DIST_DIR` names another. */
const DEFAULT_FULL_ROOT = "dist-full";

type FullBuildOptions = {
  cwd?: string;
  /** The configured full-build root; default `CHRONICLE_FULL_DIST_DIR`, else `dist-full`. */
  fullRoot?: string;
  /** The public media folder; default the pipeline's `media/`. */
  publicMediaDir?: string;
};

/**
 * Node-only. Whether a full build may write into `outDir`.
 *
 * A full build contains the private photos' pages and data. Uploading it as the public site would
 * be the worst possible mistake, so the output is held to one answer: it must be EXACTLY the
 * configured full-build root (default `dist-full/`), and that root must not be, or lie inside,
 * anything that is published: `dist/`, `public/` or the public media folder. Paths are compared by
 * the real path of their nearest existing ancestor (so a link to `dist` is seen as `dist`, also for
 * a folder that does not exist yet), and a path with a symbolic link anywhere below the project is
 * refused outright: nothing legitimate needs one, and a link can be re-pointed later. The run must
 * also name the folder explicitly (an unset variable means Astro's default, which is `dist/`).
 */
export function assertFullBuildOutDir(outDir: string | undefined, options: FullBuildOptions = {}): void {
  const cwd = options.cwd ?? process.cwd();
  const refuse = (reason: string): never => {
    throw new Error(
      `CHRONICLE_AUDIENCE=full builds everything, private photos included, so it may only write into the full-build folder (pnpm build:full → dist-full): ${reason}.`,
    );
  };
  if (outDir === undefined || outDir.trim() === "") {
    refuse("CHRONICLE_DIST_DIR is not set, so the output would go to dist/, the public site");
  }
  const target = resolve(cwd, outDir ?? "");
  const fullRoot = resolve(cwd, options.fullRoot ?? (process.env["CHRONICLE_FULL_DIST_DIR"]?.trim() || DEFAULT_FULL_ROOT));
  const published = [
    resolve(cwd, PUBLIC_OUT_DIR),
    resolve(cwd, "public"),
    options.publicMediaDir ?? chronicleMediaDir(cwd),
  ].map(canonical);
  const real = canonical(target);
  const inside = (folder: string, path: string): boolean => path === folder || path.startsWith(folder + sep);
  for (const folder of [real, canonical(fullRoot)]) {
    if (published.some((place) => inside(place, folder))) {
      refuse("the output folder is, or is inside, a folder that gets published (dist/, public/ or the media folder)");
    }
  }
  if (hasSymlink(cwd, target)) refuse("the output path contains a symbolic link");
  if (target !== fullRoot) {
    refuse(`the output folder "${basename(target)}" is not the configured full-build root (${basename(fullRoot)})`);
  }
}

/** The path with the symlinks of its nearest existing ancestor resolved; the rest as given. */
function canonical(path: string): string {
  let existing = path;
  const rest: string[] = [];
  for (;;) {
    try {
      return join(realpathSync(existing), ...rest.reverse());
    } catch {
      const parent = dirname(existing);
      if (parent === existing) return path;
      rest.push(basename(existing));
      existing = parent;
    }
  }
}

/** Whether any existing component of `target` below the project folder (or its last one, outside it) is a symlink. */
function hasSymlink(cwd: string, target: string): boolean {
  const below = relative(cwd, target);
  const outside = below.startsWith("..") || isAbsolute(below);
  const parts = outside ? [target] : below.split(sep).map((_, index, all) => join(cwd, ...all.slice(0, index + 1)));
  return parts.some((part) => {
    try {
      return lstatSync(part).isSymbolicLink();
    } catch {
      return false;
    }
  });
}

/**
 * Which audience this run builds for: `CHRONICLE_AUDIENCE` unset or `public` is the public site;
 * `full` shows private photos too, in `astro dev` (so the owner can check them locally, on 127.0.0.1
 * only: `fullAudienceHost`) or in `pnpm build:full` into the full-build folder
 * (`assertFullBuildOutDir`), which is deployed behind the login gate and never as the public site. Any other value is an error.
 */
export function resolveAudience(
  value: string | undefined,
  dev: boolean,
  outDir?: string,
  options?: FullBuildOptions,
): Audience {
  const requested = value?.trim().toLowerCase() ?? "";
  if (requested === "" || requested === "public") return "public";
  if (requested === "full") {
    if (!dev) assertFullBuildOutDir(outDir, options);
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

/**
 * The host a dev or preview server with the full audience may listen on: the local machine only. A
 * server that shows private photos must not be reachable from the network, so `--host` or a `host`
 * setting that opens it is refused instead of obeyed.
 */
export function fullAudienceHost(configured: unknown): "127.0.0.1" {
  if (configured === undefined || configured === false || configured === "127.0.0.1" || configured === "localhost" || configured === "::1") {
    return "127.0.0.1";
  }
  throw new Error(
    `The full audience shows private photos, so the server may listen on 127.0.0.1 only (the host is ${JSON.stringify(configured)}). Remove --host / server.host.`,
  );
}

import { lstatSync, realpathSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import type { Audience } from "@/lib/audience";
import { SHARE_ID_PATTERN } from "@/lib/shares";
import { chronicleMediaDir } from "./chronicle-paths";

/** The folder of the public build (`pnpm build`), the one that is uploaded to the public docroot. */
const PUBLIC_OUT_DIR = "dist";

/** The one folder a full build may be written to, unless `CHRONICLE_FULL_DIST_DIR` names another. */
const DEFAULT_FULL_ROOT = "dist-full";

/** The folder of the share builds: each goes to `<root>/<share id>/site`; `CHRONICLE_SHARES_DIST_DIR` names another root. */
const DEFAULT_SHARES_ROOT = "dist-shares";

/** The audiences of a run: the filter's two, and a share (the public site plus one shared item, `shareView`). */
type BuildAudience = Audience | "share";

type FullBuildOptions = {
  cwd?: string;
  /** The configured full-build root; default `CHRONICLE_FULL_DIST_DIR`, else `dist-full`. */
  fullRoot?: string;
  /** The root of the share builds; default `CHRONICLE_SHARES_DIST_DIR`, else `dist-shares`. */
  sharesRoot?: string;
  /** The share being built; default `CHRONICLE_SHARE_ID`. */
  shareId?: string | undefined;
  /** The public media folder; default the pipeline's `media/`. */
  publicMediaDir?: string;
};

type Isolation = {
  cwd: string;
  /** The folder the build writes into, as given. */
  target: string;
  /** The configured root that holds builds of this kind. */
  root: string;
  /** The only folder this kind of build may write into. */
  expected: string;
  publicMediaDir?: string | undefined;
  refuse: (reason: string) => never;
  /** What the refusal says about the folder that does not match. */
  mismatch: string;
};

/**
 * The checks the full build and a share build have in common: the root is not, and does not lie
 * inside, anything that is published (`dist/`, `public/`, the public media folder), the output path
 * contains no symbolic link, and the output is exactly the one folder this kind of build owns.
 * Paths are compared by the real path of their nearest existing ancestor.
 */
function assertIsolated({ cwd, target, root, expected, publicMediaDir, refuse, mismatch }: Isolation): void {
  const published = [
    resolve(cwd, PUBLIC_OUT_DIR),
    resolve(cwd, "public"),
    publicMediaDir ?? chronicleMediaDir(cwd),
  ].map(canonical);
  const real = canonical(target);
  const inside = (folder: string, path: string): boolean => path === folder || path.startsWith(folder + sep);
  for (const folder of [real, canonical(root)]) {
    if (published.some((place) => inside(place, folder))) {
      refuse("the output folder is, or is inside, a folder that gets published (dist/, public/ or the media folder)");
    }
  }
  if (hasSymlink(cwd, target)) refuse("the output path contains a symbolic link");
  if (target !== expected) refuse(mismatch);
}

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
  assertIsolated({
    cwd,
    target,
    root: fullRoot,
    expected: fullRoot,
    publicMediaDir: options.publicMediaDir,
    refuse,
    mismatch: `the output folder "${basename(target)}" is not the configured full-build root (${basename(fullRoot)})`,
  });
}

/**
 * Node-only. Whether a share build may write into `outDir`: exactly `<shares root>/<share id>/site` (or `<share id>.staging/site`, which `pnpm share` swaps in)
 * (default `dist-shares/`), under the same isolation rules as the full build. A share build holds
 * private photos' pages for one guest; it must never land in the public site or in another share's
 * folder. The messages never contain the id.
 */
export function assertShareBuildOutDir(outDir: string | undefined, options: FullBuildOptions = {}): void {
  const cwd = options.cwd ?? process.cwd();
  const refuse = (reason: string): never => {
    throw new Error(
      `CHRONICLE_AUDIENCE=share builds one shared item with its private photos, so it may only write into dist-shares/<share id>/site, or its .staging twin (pnpm share): ${reason}.`,
    );
  };
  const id = options.shareId ?? process.env["CHRONICLE_SHARE_ID"]?.trim();
  if (id === undefined || !SHARE_ID_PATTERN.test(id)) refuse("CHRONICLE_SHARE_ID is missing or is not a share id");
  if (outDir === undefined || outDir.trim() === "") {
    refuse("CHRONICLE_DIST_DIR is not set, so the output would go to dist/, the public site");
  }
  const root = resolve(cwd, options.sharesRoot ?? (process.env["CHRONICLE_SHARES_DIST_DIR"]?.trim() || DEFAULT_SHARES_ROOT));
  const target = resolve(cwd, outDir ?? "");
  // The CLI builds into `<id>.staging/site` and swaps the folder in when the build worked.
  const staging = resolve(root, `${id ?? ""}.staging`, "site");
  assertIsolated({
    cwd,
    target,
    root,
    expected: target === staging ? staging : resolve(root, id ?? "", "site"),
    publicMediaDir: options.publicMediaDir,
    refuse,
    mismatch: `the output folder is not <${basename(root)}>/<share id>/site`,
  });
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
 * `share` is the public site plus one shared item, built by `pnpm share` into `dist-shares/<id>/site`
 * (`assertShareBuildOutDir`); `full` shows private photos too, in `astro dev` (so the owner can check them locally, on 127.0.0.1
 * only: `fullAudienceHost`) or in `pnpm build:full` into the full-build folder
 * (`assertFullBuildOutDir`), which is deployed behind the login gate and never as the public site. Any other value is an error.
 */
export function resolveAudience(
  value: string | undefined,
  dev: boolean,
  outDir?: string,
  options?: FullBuildOptions,
): BuildAudience {
  const requested = value?.trim().toLowerCase() ?? "";
  if (requested === "" || requested === "public") return "public";
  if (requested === "full") {
    if (!dev) assertFullBuildOutDir(outDir, options);
    return "full";
  }
  if (requested === "share") {
    // A share is built by `pnpm share` into its own folder, never served by the dev server.
    if (dev) throw new Error("CHRONICLE_AUDIENCE=share is for the share builds (pnpm share), not for the dev server.");
    assertShareBuildOutDir(outDir, options);
    return "share";
  }
  throw new Error(`CHRONICLE_AUDIENCE must be "public", "full" or "share", got "${value}".`);
}

/** Set in the process of a dev server whose visitor has signed in (`integrations/chronicle-dev-login.ts`). */
export const DEV_SIGNED_IN = "CHRONICLE_DEV_SIGNED_IN";

/** The visitor of this dev server has signed in, so it shows what the gate shows a signed-in visitor. */
export function isDevSignedIn(): boolean {
  return process.env[DEV_SIGNED_IN] === "1";
}

/** The audience of the running process (`astro dev` or `astro build`). A build never looks at the dev sign-in. */
export function currentAudience(dev: boolean): BuildAudience {
  if (dev && isDevSignedIn()) return "full";
  return resolveAudience(process.env["CHRONICLE_AUDIENCE"], dev, process.env["CHRONICLE_DIST_DIR"]);
}

/** A build (not the dev server) of the full audience: the site behind the login gate. */
export function isFullBuild(dev: boolean): boolean {
  return !dev && currentAudience(dev) === "full";
}

/** A build (not the dev server) of one share: the public site plus the shared item, for a guest behind the gate. */
export function isShareBuild(dev: boolean): boolean {
  return !dev && currentAudience(dev) === "share";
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

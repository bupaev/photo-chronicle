/**
 * The files behind `pnpm publish:plan` and `pnpm deploy`: where the public tree lives, reading it
 * into a manifest, the previously recorded manifest and the index, and recording a manifest. The
 * comparison itself is the pure `plan.ts`.
 */
import { createHash } from "node:crypto";
import { copyFile, lstat, mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import { chronicleIndexSchema } from "../../src/lib/schema.ts";
import type { ChronicleIndex } from "../../src/lib/schema.ts";
import { emptyManifest, parseManifest } from "./plan.ts";
import type { Manifest } from "./plan.ts";

type PublishPlaces = {
  /** The pipeline output (`CHRONICLE_OUT_DIR`, `.chronicle`). */
  out: string;
  /** The public build (`CHRONICLE_DIST_DIR`, `dist`). */
  dist: string;
  /**
   * What was published to THIS target (host and docroot): `.chronicle-deploy/<target>/`. It lives outside
   * `.chronicle/` so that cleaning the pipeline output never forgets what is on a server, and it is
   * per target so that a privacy deletion done on one server is still due on the other.
   */
  stateDir: string;
  /** The manifest of the tree recorded after the last upload. */
  manifestPath: string;
  /** Where the single, target-less state files lived before targets existed (`.chronicle/`). */
  legacyDir: string;
};

/** A short, stable, readable name of a target: `<host>__<docroot>`; `local` when no FTP host is configured. */
export function targetSlug(env: NodeJS.ProcessEnv): string {
  const host = env["CHRONICLE_FTP_HOST"]?.trim();
  if (!host) return "local";
  const docroot = env["CHRONICLE_FTP_DOCROOT"]?.trim() || "public_html";
  return `${host}__${docroot}`.replaceAll(/[/:]/g, "-").replaceAll(/[^A-Za-z0-9._-]/g, "_");
}

export function publishPlaces(env: NodeJS.ProcessEnv = process.env, cwd = process.cwd()): PublishPlaces {
  const out = resolve(cwd, env["CHRONICLE_OUT_DIR"]?.trim() || ".chronicle");
  const stateDir = resolve(cwd, env["CHRONICLE_DEPLOY_STATE_DIR"]?.trim() || ".chronicle-deploy", targetSlug(env));
  return {
    out,
    dist: resolve(cwd, env["CHRONICLE_DIST_DIR"]?.trim() || "dist"),
    stateDir,
    manifestPath: join(stateDir, "published-manifest.json"),
    legacyDir: out,
  };
}

/** The text of a file, or null when it is not there; any other failure (permissions, a directory ...) is an error, not "nothing recorded". */
export async function readIfExists(path: string): Promise<string | null> {
  try {
    return await readFile(path, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

const STATE_FILES = ["published-manifest.json", "published-private.json", "deploy-later.json"];

/**
 * Once: the state files of the time before targets existed (`.chronicle/published-manifest.json` ...) are
 * moved to this target, which is the one that has been deployed to so far. Nothing is moved when the
 * target already has a manifest. Returns whether it moved anything.
 */
export async function migrateLegacyState({ stateDir, legacyDir }: PublishPlaces): Promise<boolean> {
  if (basename(stateDir) === "local") return false; // no target: nothing to attribute the old state to
  if ((await readIfExists(join(stateDir, "published-manifest.json"))) !== null) return false;
  if ((await readIfExists(join(legacyDir, "published-manifest.json"))) === null) return false;
  await mkdir(stateDir, { recursive: true });
  const names = (await readdir(legacyDir)).filter((name) => STATE_FILES.includes(name) || /^published-manifest\.\d+\.json$/.test(name));
  for (const name of names) await rename(join(legacyDir, name), join(stateDir, name));
  await pruneBackups(stateDir);
  return true;
}

const BACKUP = /^published-manifest\.(\d+)\.json$/;
const KEEP_BACKUPS = 5;

async function pruneBackups(stateDir: string): Promise<void> {
  const backups = (await readdir(stateDir)).filter((name) => BACKUP.test(name)).sort((a, b) => Number(BACKUP.exec(b)?.[1]) - Number(BACKUP.exec(a)?.[1]));
  for (const name of backups.slice(KEEP_BACKUPS)) await rm(join(stateDir, name), { force: true });
}

async function walk(root: string, prefix = ""): Promise<string[]> {
  const entries = await readdir(join(root, prefix), { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const relative = prefix === "" ? entry.name : `${prefix}/${entry.name}`;
    if (entry.isSymbolicLink()) continue; // `preview:local` links the media folder in
    if (entry.isDirectory()) files.push(...(await walk(root, relative)));
    else files.push(relative);
  }
  return files;
}

/** The public tree as the docroot will see it: dist/ (without a linked media) and `.chronicle/media` under `media/`. */
export async function currentTree({ out, dist }: PublishPlaces): Promise<Manifest> {
  const files: Record<string, string> = {};
  for (const file of await walk(dist)) {
    files[file] = createHash("sha256").update(await readFile(join(dist, file))).digest("hex");
  }
  // Media names carry a hash of their bytes (immutable), so the size is the fingerprint.
  const mediaRoot = join(out, "media");
  for (const file of await walk(mediaRoot).catch(() => [])) {
    files[`media/${file}`] = `size:${(await lstat(join(mediaRoot, file))).size}`;
  }
  return { version: 1, recordedAt: new Date().toISOString(), files };
}

/** The manifest of the last recorded upload; an empty one (everything is an upload) when there is none. */
export async function previousManifest({ manifestPath }: PublishPlaces): Promise<{ manifest: Manifest; recorded: boolean }> {
  const text = await readIfExists(manifestPath); // only a missing file means "nothing recorded"
  return text === null ? { manifest: emptyManifest(), recorded: false } : { manifest: parseManifest(text), recorded: true };
}

/** The index, or null when the pipeline has not run. */
export async function readIndex({ out }: PublishPlaces): Promise<ChronicleIndex | null> {
  const raw = await readFile(join(out, "index.json"), "utf8").catch(() => null);
  return raw === null ? null : chronicleIndexSchema.parse(JSON.parse(raw));
}

/** Remembers a tree as the published one; the previous manifest is kept next to it (the last five). */
export async function recordManifest({ stateDir, manifestPath }: PublishPlaces, tree: Manifest): Promise<void> {
  await mkdir(stateDir, { recursive: true });
  if ((await readIfExists(manifestPath)) !== null) await copyFile(manifestPath, join(stateDir, `published-manifest.${Date.now()}.json`));
  await writeFile(manifestPath, `${JSON.stringify(tree, null, 2)}\n`);
  await pruneBackups(stateDir);
}

/** The files of `.chronicle/media-private/` as `<year>/<file>` paths (never uploaded to the docroot); empty when there is none. */
export async function currentPrivateMedia({ out }: PublishPlaces): Promise<string[]> {
  return (await walk(join(out, "media-private")).catch(() => [])).sort();
}

/** The private media recorded after the last deploy, or null when none was recorded yet. */
export async function readPrivateRecord({ stateDir }: PublishPlaces): Promise<string[] | null> {
  const text = await readIfExists(join(stateDir, "published-private.json"));
  if (text === null) return null;
  const data: unknown = JSON.parse(text);
  const files = typeof data === "object" && data !== null && "files" in data ? data.files : null;
  if (!Array.isArray(files) || !files.every((file): file is string => typeof file === "string")) throw new Error("published-private.json is not a list of files.");
  return files;
}

export async function recordPrivate({ stateDir }: PublishPlaces, files: readonly string[]): Promise<void> {
  await mkdir(stateDir, { recursive: true });
  await writeFile(join(stateDir, "published-private.json"), `${JSON.stringify({ version: 1, recordedAt: new Date().toISOString(), files }, null, 2)}\n`);
}

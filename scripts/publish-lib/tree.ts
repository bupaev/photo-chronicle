/**
 * The files behind `pnpm publish:plan` and `pnpm deploy`: where the public tree lives, reading it
 * into a manifest, the previously recorded manifest and the index, and recording a manifest. The
 * comparison itself is the pure `plan.ts`.
 */
import { createHash } from "node:crypto";
import { copyFile, lstat, readdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { chronicleIndexSchema } from "../../src/lib/schema.ts";
import type { ChronicleIndex } from "../../src/lib/schema.ts";
import { emptyManifest, parseManifest } from "./plan.ts";
import type { Manifest } from "./plan.ts";

type PublishPlaces = {
  /** The pipeline output (`CHRONICLE_OUT_DIR`, `.chronicle`). */
  out: string;
  /** The public build (`CHRONICLE_DIST_DIR`, `dist`). */
  dist: string;
  /** The manifest of the tree recorded after the last upload. */
  manifestPath: string;
};

export function publishPlaces(env: NodeJS.ProcessEnv = process.env, cwd = process.cwd()): PublishPlaces {
  const out = resolve(cwd, env["CHRONICLE_OUT_DIR"]?.trim() || ".chronicle");
  return {
    out,
    dist: resolve(cwd, env["CHRONICLE_DIST_DIR"]?.trim() || "dist"),
    manifestPath: join(out, "published-manifest.json"),
  };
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
  const text = await readFile(manifestPath, "utf8").catch(() => null);
  return text === null ? { manifest: emptyManifest(), recorded: false } : { manifest: parseManifest(text), recorded: true };
}

/** The index, or null when the pipeline has not run. */
export async function readIndex({ out }: PublishPlaces): Promise<ChronicleIndex | null> {
  const raw = await readFile(join(out, "index.json"), "utf8").catch(() => null);
  return raw === null ? null : chronicleIndexSchema.parse(JSON.parse(raw));
}

/** Remembers a tree as the published one; the previous manifest is kept next to it. */
export async function recordManifest({ out, manifestPath }: PublishPlaces, tree: Manifest): Promise<void> {
  const old = await readFile(manifestPath, "utf8").catch(() => null);
  if (old !== null) await copyFile(manifestPath, join(out, `published-manifest.${Date.now()}.json`));
  await writeFile(manifestPath, `${JSON.stringify(tree, null, 2)}\n`);
}

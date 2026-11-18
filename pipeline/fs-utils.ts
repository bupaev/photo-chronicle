import { randomBytes } from "node:crypto";
import { chmod, mkdir, readdir, rename, rmdir, unlink, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

/**
 * Writes to a temporary sibling (random name, created exclusively with `wx`, so an existing file or
 * link is never written through) and renames it into place. `mode` is the file's permission (the
 * index and the cache hold names and private paths: 600); `dirMode` that of the folders it creates
 * (the private media folder: 700).
 */
export async function writeFileAtomic(
  path: string,
  data: string | Uint8Array,
  options: { mode?: number; dirMode?: number } = {},
): Promise<void> {
  await mkdir(dirname(path), { recursive: true, ...(options.dirMode === undefined ? {} : { mode: options.dirMode }) });
  const temp = `${path}.${randomBytes(8).toString("hex")}.tmp`;
  try {
    await writeFile(temp, data, { flag: "wx", ...(options.mode === undefined ? {} : { mode: options.mode }) });
    await rename(temp, path);
  } catch (error) {
    await unlink(temp).catch(() => undefined);
    throw error;
  }
}

/** Moves a file within a root (a rename; the target folder is created). */
export async function moveFile(root: string, from: string, to: string): Promise<void> {
  // A file that moves into the private root becomes the owner's alone, like a new one written there.
  const toPrivate = to.startsWith("media-private/");
  await mkdir(dirname(join(root, to)), { recursive: true, ...(toPrivate ? { mode: 0o700 } : {}) });
  await rename(join(root, from), join(root, to));
  if (toPrivate) await chmod(join(root, to), 0o600);
}

/** Recursively lists files below `root` as forward-slash paths relative to it. */
export async function listFiles(root: string, prefix = ""): Promise<string[]> {
  const entries = await readdir(join(root, prefix), { withFileTypes: true }).catch(
    (error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return [];
      throw error;
    },
  );
  const files: string[] = [];
  for (const entry of entries) {
    const relative = prefix === "" ? entry.name : `${prefix}/${entry.name}`;
    if (entry.isDirectory()) files.push(...(await listFiles(root, relative)));
    else files.push(relative);
  }
  return files;
}

type PruneResult = {
  removedFiles: string[];
  removedDirs: string[];
};

/** Removes empty directories below `root` (not `root` itself), deepest first; returns them relative to it. */
async function removeEmptyDirs(root: string, prefix = ""): Promise<string[]> {
  const entries = await readdir(join(root, prefix), { withFileTypes: true }).catch(() => []);
  const removed: string[] = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const relative = prefix === "" ? entry.name : `${prefix}/${entry.name}`;
    removed.push(...(await removeEmptyDirs(root, relative)));
    if ((await readdir(join(root, relative))).length > 0) continue;
    await rmdir(join(root, relative));
    removed.push(relative);
  }
  return removed;
}

/**
 * Makes a folder tree owner-only: folders 700, files 600. Run on the private media root after every
 * pipeline run, so that a root made by an older version (default modes) is tightened too.
 */
export async function restrictTree(root: string): Promise<void> {
  const entries = await readdir(root, { withFileTypes: true }).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return null;
    throw error;
  });
  if (entries === null) return;
  await chmod(root, 0o700);
  for (const entry of entries) {
    const path = join(root, entry.name);
    if (entry.isDirectory()) await restrictTree(path);
    else if (entry.isFile()) await chmod(path, 0o600);
  }
}

/** Deletes files under `mediaRoot` that are not in `keep`, then empty directories. */
export async function pruneMedia(
  mediaRoot: string,
  keep: ReadonlySet<string>,
): Promise<PruneResult> {
  const removedFiles: string[] = [];
  for (const file of await listFiles(mediaRoot)) {
    if (keep.has(file)) continue;
    await unlink(join(mediaRoot, file));
    removedFiles.push(file);
  }
  return { removedFiles, removedDirs: await removeEmptyDirs(mediaRoot) };
}

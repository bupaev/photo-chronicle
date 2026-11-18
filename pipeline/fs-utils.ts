import { randomBytes } from "node:crypto";
import { mkdir, readdir, rename, rmdir, unlink, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

/** Writes to a temporary sibling and renames it into place. */
export async function writeFileAtomic(
  path: string,
  data: string | Uint8Array,
): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  const temp = `${path}.${randomBytes(4).toString("hex")}.tmp`;
  try {
    await writeFile(temp, data);
    await rename(temp, path);
  } catch (error) {
    await unlink(temp).catch(() => undefined);
    throw error;
  }
}

/** Moves a file within a root (a rename; the target folder is created). */
export async function moveFile(root: string, from: string, to: string): Promise<void> {
  await mkdir(dirname(join(root, to)), { recursive: true });
  await rename(join(root, from), join(root, to));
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

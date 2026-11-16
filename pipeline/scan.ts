import { readdir } from "node:fs/promises";
import { extname, join } from "node:path";
import { albumId } from "./ids.ts";
import { photoIdFromFileName } from "./ids.ts";
import { parseFolderName } from "./folder-name.ts";

export type FileKind = "photo" | "ignored" | "unsupported";

/** Photos are .jpg/.jpeg; dotfiles and markdown are ignored silently; the rest is unsupported. */
export function classifyFile(name: string): FileKind {
  if (name.startsWith(".")) return "ignored";
  const extension = extname(name).toLowerCase();
  if (extension === ".jpg" || extension === ".jpeg") return "photo";
  if (extension === ".md") return "ignored";
  return "unsupported";
}

export type SourcePhoto = {
  id: string;
  /** Relative to the content root, forward slashes. */
  file: string;
  absolutePath: string;
  fileName: string;
  /** Album folder name, or null for a photo directly in the root. */
  dirName: string | null;
};

export type AlbumFolder = {
  id: string;
  dirName: string;
  title: string;
  date: string;
};

export type ScanResult = {
  photos: SourcePhoto[];
  albumFolders: AlbumFolder[];
  warnings: string[];
};

export type DuplicateId = { id: string; files: string[] };

export function findDuplicateIds(photos: readonly SourcePhoto[]): DuplicateId[] {
  const byId = new Map<string, string[]>();
  for (const photo of photos) {
    byId.set(photo.id, [...(byId.get(photo.id) ?? []), photo.file]);
  }
  return [...byId]
    .filter(([, files]) => files.length > 1)
    .map(([id, files]) => ({ id, files }));
}

export function findDuplicateAlbumIds(folders: readonly AlbumFolder[]): DuplicateId[] {
  const byId = new Map<string, string[]>();
  for (const folder of folders) {
    byId.set(folder.id, [...(byId.get(folder.id) ?? []), folder.dirName]);
  }
  return [...byId]
    .filter(([, names]) => names.length > 1)
    .map(([id, names]) => ({ id, files: names }));
}

async function readDirectory(path: string) {
  const entries = await readdir(path, { withFileTypes: true });
  return entries.sort((a, b) => a.name.localeCompare(b.name, "en"));
}

export async function scanContentRoot(contentDir: string): Promise<ScanResult> {
  const photos: SourcePhoto[] = [];
  const albumFolders: AlbumFolder[] = [];
  const warnings: string[] = [];

  const addPhoto = (dirName: string | null, fileName: string) => {
    const file = dirName === null ? fileName : `${dirName}/${fileName}`;
    photos.push({
      id: photoIdFromFileName(fileName),
      file,
      absolutePath: join(contentDir, ...file.split("/")),
      fileName,
      dirName,
    });
  };

  for (const entry of await readDirectory(contentDir)) {
    if (entry.name.startsWith(".")) continue;
    if (!entry.isDirectory()) {
      const kind = classifyFile(entry.name);
      if (kind === "photo") addPhoto(null, entry.name);
      if (kind === "unsupported")
        warnings.push(`${entry.name}: unsupported file type, skipped`);
      continue;
    }

    const parsed = parseFolderName(entry.name);
    if (parsed) {
      albumFolders.push({
        id: albumId(parsed.title, parsed.date),
        dirName: entry.name,
        title: parsed.title,
        date: parsed.date,
      });
    } else {
      warnings.push(
        `${entry.name}: folder name is neither "YYYYMMDD - Title" nor "YYYY-MM-DD Title"; its photos are included without an album`,
      );
    }

    for (const child of await readDirectory(join(contentDir, entry.name))) {
      if (child.name.startsWith(".")) continue;
      const path = `${entry.name}/${child.name}`;
      if (child.isDirectory()) {
        warnings.push(`${path}: nested folders are not supported, skipped`);
        continue;
      }
      const kind = classifyFile(child.name);
      if (kind === "photo") addPhoto(parsed ? entry.name : null, child.name);
      if (kind === "unsupported")
        warnings.push(`${path}: unsupported file type, skipped`);
    }
  }
  return { photos, albumFolders, warnings };
}

/**
 * Walks the content root: which files are photos, which folders are album folders. Read-only; the
 * content root is never modified. File classification (`classifyFile`) is where a new media kind
 * would be recognised.
 */
import { readdir } from "node:fs/promises";
import { extname, join } from "node:path";
import { photoIdFromFileName } from "./ids.ts";
import { parseFolderName } from "./folder-name.ts";

/** The people registry's file name in the content root. */
export const PEOPLE_FILE_NAME = "people.yaml";

type FileKind = "photo" | "ignored" | "unsupported";

function isMarkdownFile(name: string): boolean {
  return !name.startsWith(".") && name.toLowerCase().endsWith(".md");
}

/** Photos are .jpg/.jpeg; dotfiles and markdown are ignored silently; the rest is unsupported. */
export function classifyFile(name: string): FileKind {
  if (name.startsWith(".")) return "ignored";
  // The people registry (`people.ts`) lives in the content root.
  if (name === PEOPLE_FILE_NAME) return "ignored";
  const extension = extname(name).toLowerCase();
  if (extension === ".jpg" || extension === ".jpeg") return "photo";
  if (isMarkdownFile(name)) return "ignored";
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

/** A folder named `YYYYMMDD - Title`. It is a public album or story only if it has markdown. */
export type AlbumFolder = {
  dirName: string;
  /** Title and date from the folder name; the front matter may override them. */
  title: string;
  date: string;
  /** The markdown file used (alphabetically first), relative to the folder; null if none. */
  markdownFile: string | null;
};

type ScanResult = {
  photos: SourcePhoto[];
  albumFolders: AlbumFolder[];
  warnings: string[];
};

type DuplicateId = { id: string; files: string[] };

export function findDuplicateIds(photos: readonly SourcePhoto[]): DuplicateId[] {
  const byId = new Map<string, string[]>();
  for (const photo of photos) {
    byId.set(photo.id, [...(byId.get(photo.id) ?? []), photo.file]);
  }
  return [...byId]
    .filter(([, files]) => files.length > 1)
    .map(([id, files]) => ({ id, files }));
}

/** Albums and stories share one id space (`/album/<id>/` and `/story/<id>/` stay unambiguous). */
export function findDuplicateAlbumIds(
  entries: readonly { id: string; dirName: string }[],
): DuplicateId[] {
  const byId = new Map<string, string[]>();
  for (const entry of entries) {
    byId.set(entry.id, [...(byId.get(entry.id) ?? []), entry.dirName]);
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

  /**
   * `directory` is where the file really is (null: the root); `albumDirName` is the album folder
   * it belongs to, which is a different question: a folder whose name is not a valid album name
   * still holds photos, they just belong to no album.
   */
  const addPhoto = (
    directory: string | null,
    albumDirName: string | null,
    fileName: string,
  ) => {
    const file = directory === null ? fileName : `${directory}/${fileName}`;
    photos.push({
      id: photoIdFromFileName(fileName),
      file,
      absolutePath: join(contentDir, ...file.split("/")),
      fileName,
      dirName: albumDirName,
    });
  };

  for (const entry of await readDirectory(contentDir)) {
    if (entry.name.startsWith(".")) continue;
    if (!entry.isDirectory()) {
      const kind = classifyFile(entry.name);
      if (kind === "photo") addPhoto(null, null, entry.name);
      if (kind === "unsupported")
        warnings.push(`${entry.name}: unsupported file type, skipped`);
      continue;
    }

    const parsed = parseFolderName(entry.name);
    const children = await readDirectory(join(contentDir, entry.name));
    const markdown = children
      .filter((child) => child.isFile() && isMarkdownFile(child.name))
      .map((child) => child.name);
    if (parsed) {
      albumFolders.push({
        dirName: entry.name,
        title: parsed.title,
        date: parsed.date,
        markdownFile: markdown[0] ?? null,
      });
      if (markdown.length > 1) {
        warnings.push(
          `${entry.name}: ${markdown.length} markdown files (${markdown.join(", ")}), using ${markdown[0]}`,
        );
      }
    } else {
      warnings.push(
        `${entry.name}: folder name is neither "YYYYMMDD - Title" nor "YYYY-MM-DD Title"; its photos are included without an album`,
      );
      if (markdown.length > 0) {
        warnings.push(
          `${entry.name}: markdown ignored because the folder name is not valid`,
        );
      }
    }

    for (const child of children) {
      if (child.name.startsWith(".")) continue;
      const path = `${entry.name}/${child.name}`;
      if (child.isDirectory()) {
        warnings.push(`${path}: nested folders are not supported, skipped`);
        continue;
      }
      const kind = classifyFile(child.name);
      if (kind === "photo") addPhoto(entry.name, parsed ? entry.name : null, child.name);
      if (kind === "unsupported")
        warnings.push(`${path}: unsupported file type, skipped`);
    }
  }
  return { photos, albumFolders, warnings };
}

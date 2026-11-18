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

type FileKind = "photo" | "video" | "ignored" | "unsupported";

/** Extensions of video containers. Whether a file has a real video stream is decided by ffprobe later. */
const VIDEO_EXTENSIONS: ReadonlySet<string> = new Set([".mp4", ".mov", ".m4v"]);

/** Image extensions whose stem next to a `.mov` makes it the companion clip of a Live Photo. */
const IMAGE_EXTENSIONS: ReadonlySet<string> = new Set([
  ".jpg", ".jpeg", ".heic", ".heif", ".png", ".tif", ".tiff", ".dng", ".webp",
]);

function isMarkdownFile(name: string): boolean {
  return !name.startsWith(".") && name.toLowerCase().endsWith(".md");
}

/**
 * Photos are .jpg/.jpeg and videos .mp4/.mov/.m4v (by extension only: the video stream is checked by
 * ffprobe in the video step); dotfiles and markdown are ignored silently; the rest is unsupported.
 */
export function classifyFile(name: string): FileKind {
  if (name.startsWith(".")) return "ignored";
  // The people registry (`people.ts`) lives in the content root.
  if (name === PEOPLE_FILE_NAME) return "ignored";
  const extension = extname(name).toLowerCase();
  if (extension === ".jpg" || extension === ".jpeg") return "photo";
  if (VIDEO_EXTENSIONS.has(extension)) return "video";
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

/** A video file; the same shape as a photo (id, path, folder), the kind is the list it is in. */
type SourceVideo = SourcePhoto;

type ScanResult = {
  photos: SourcePhoto[];
  videos: SourceVideo[];
  /** Notes that are not problems (a skipped Live Photo companion); printed as info lines. */
  infos: string[];
  albumFolders: AlbumFolder[];
  warnings: string[];
};

type DuplicateId = { id: string; files: string[] };

export function findDuplicateIds(photos: readonly { id: string; file: string }[]): DuplicateId[] {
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

function stemOf(name: string): string {
  const dot = name.lastIndexOf(".");
  return (dot > 0 ? name.slice(0, dot) : name).toLowerCase();
}

/**
 * Whether a `.mov` is the companion clip of a Live Photo: an image with the same stem (case
 * ignored) is in the same folder. The still is the content; nothing is published for the clip.
 */
export function isLivePhotoCompanion(fileName: string, siblings: readonly string[]): boolean {
  if (extname(fileName).toLowerCase() !== ".mov") return false;
  const stem = stemOf(fileName);
  return siblings.some(
    (name) => !name.startsWith(".") && IMAGE_EXTENSIONS.has(extname(name).toLowerCase()) && stemOf(name) === stem,
  );
}

async function readDirectory(path: string) {
  const entries = await readdir(path, { withFileTypes: true });
  return entries.sort((a, b) => a.name.localeCompare(b.name, "en"));
}

export async function scanContentRoot(contentDir: string): Promise<ScanResult> {
  const photos: SourcePhoto[] = [];
  const videos: SourceVideo[] = [];
  const infos: string[] = [];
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
    into: SourcePhoto[] = photos,
  ) => {
    const file = directory === null ? fileName : `${directory}/${fileName}`;
    into.push({
      id: photoIdFromFileName(fileName),
      file,
      absolutePath: join(contentDir, ...file.split("/")),
      fileName,
      dirName: albumDirName,
    });
  };

  /** Adds a video unless it is a Live Photo's companion clip (then an info line says so). */
  const addVideo = (
    directory: string | null,
    albumDirName: string | null,
    fileName: string,
    siblings: readonly string[],
  ) => {
    if (isLivePhotoCompanion(fileName, siblings)) {
      infos.push(
        `${directory === null ? fileName : `${directory}/${fileName}`}: Live Photo companion clip, skipped`,
      );
      return;
    }
    addPhoto(directory, albumDirName, fileName, videos);
  };

  const rootEntries = await readDirectory(contentDir);
  const rootNames = rootEntries.filter((entry) => !entry.isDirectory()).map((entry) => entry.name);
  for (const entry of rootEntries) {
    if (entry.name.startsWith(".")) continue;
    if (!entry.isDirectory()) {
      const kind = classifyFile(entry.name);
      if (kind === "photo") addPhoto(null, null, entry.name);
      if (kind === "video") addVideo(null, null, entry.name, rootNames);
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

    const childNames = children.filter((child) => child.isFile()).map((child) => child.name);
    for (const child of children) {
      if (child.name.startsWith(".")) continue;
      const path = `${entry.name}/${child.name}`;
      if (child.isDirectory()) {
        warnings.push(`${path}: nested folders are not supported, skipped`);
        continue;
      }
      const kind = classifyFile(child.name);
      if (kind === "photo") addPhoto(entry.name, parsed ? entry.name : null, child.name);
      if (kind === "video") {
        addVideo(entry.name, parsed ? entry.name : null, child.name, childNames);
      }
      if (kind === "unsupported")
        warnings.push(`${path}: unsupported file type, skipped`);
    }
  }
  return { photos, videos, infos, albumFolders, warnings };
}

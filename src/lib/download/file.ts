import { dataPaths } from "@/lib/data-paths";
import { storyPhotoOrder } from "@/lib/collection/story-order";
import type { Album, Photo, Story } from "@/lib/schema";
import { downloadSource, type Downloadable } from "./source";

/**
 * `/data/downloads/album/<id>.json`, `/data/downloads/story/<id>.json` and
 * `/data/downloads/u/<slug>.json` (an unlisted section): what "Download all" archives, fetched when
 * the visitor clicks. `name` is the archive's folder (the album's or story's id), `items` the files
 * in page order as `[id, path, bytes]`: `path` is the media path with its audience prefix. The file is
 * made from the same photos the page shows (the audience filter has already run), so a build never
 * names a file its visitors may not have.
 */
export type DownloadFile = { name: string; items: DownloadItem[] };
type DownloadItem = [id: string, path: string, bytes: number];

/** The files of `photos`, in the order given. */
export function toDownloadFile(name: string, photos: readonly Downloadable[]): DownloadFile {
  return {
    name,
    items: photos.map((photo): DownloadItem => {
      const source = downloadSource(photo);
      return [source.id, source.path, source.bytes];
    }),
  };
}

/** The album's files: the photos its page shows, oldest first, as the pipeline ordered them. */
export function albumDownloads(album: Album, photos: readonly Photo[]): DownloadFile {
  const byId = new Map(photos.map((photo) => [photo.id, photo]));
  return toDownloadFile(album.id, album.photoIds.flatMap((id) => byId.get(id) ?? []));
}

/** The story's files: its photos in the order they appear in the text, each once (as the photo page steps through them). */
export function storyDownloads(story: Story, photos: readonly Photo[]): DownloadFile {
  const byId = new Map(photos.map((photo) => [photo.id, photo]));
  return toDownloadFile(story.id, storyPhotoOrder(story.blocks).flatMap((id) => byId.get(id) ?? []));
}

/** What the page shows before anything is fetched: how many files and how many bytes. */
export function downloadTotals(file: DownloadFile): { count: number; bytes: number } {
  return { count: file.items.length, bytes: file.items.reduce((sum, [, , bytes]) => sum + bytes, 0) };
}

/** Validates the file the browser fetched; null when it is malformed. */
export function decodeDownloadFile(value: unknown): DownloadFile | null {
  if (typeof value !== "object" || value === null) return null;
  const name: unknown = "name" in value ? value.name : undefined;
  const items: unknown = "items" in value ? value.items : undefined;
  if (typeof name !== "string" || name === "" || !Array.isArray(items)) return null;
  const decoded: DownloadItem[] = [];
  for (const item of items as unknown[]) {
    if (!Array.isArray(item) || item.length !== 3) return null;
    const [id, path, bytes]: unknown[] = item;
    if (typeof id !== "string" || id === "" || typeof path !== "string" || !/\.(?:jpg|mp4)$/.test(path)) return null;
    if (typeof bytes !== "number" || !Number.isSafeInteger(bytes) || bytes < 0) return null;
    decoded.push([id, path, bytes]);
  }
  return { name, items: decoded };
}

/** One file of the archive: its name inside the folder, where it is fetched from, how big it should be. */
export type ArchiveEntry = { name: string; path: string; bytes: number };

/** `NN-<id>.<jpg|mp4>`, numbered from 01 in page order (three digits from 100 files, and so on). */
export function archiveEntries(file: DownloadFile): ArchiveEntry[] {
  const width = Math.max(2, String(file.items.length).length);
  return file.items.map(([id, path, bytes], index) => ({
    name: `${String(index + 1).padStart(width, "0")}-${id}.${path.endsWith(".mp4") ? "mp4" : "jpg"}`,
    path,
    bytes,
  }));
}

/** The URL of the file for a collection of the public site, or of an unlisted section. */
export function downloadFileHref(target: { kind: "album" | "story"; id: string } | { slug: string }): string {
  if ("slug" in target) return dataPaths.unlistedDownload(target.slug);
  return dataPaths.download(target.kind, target.id);
}

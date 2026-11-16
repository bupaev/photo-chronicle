import type { Album, ChronicleIndex, Photo } from "../src/lib/schema.ts";
import type { AlbumFolder } from "./scan.ts";

function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Builds albums from folders and processed photos. Photos are ascending by takenAt, the cover
 * is the first one. Folders without photos are dropped (reported in `empty`).
 */
export function buildAlbums(
  folders: readonly AlbumFolder[],
  photosByDir: ReadonlyMap<string, readonly Photo[]>,
): { albums: Album[]; empty: AlbumFolder[] } {
  const albums: Album[] = [];
  const empty: AlbumFolder[] = [];
  for (const folder of folders) {
    const photos = [...(photosByDir.get(folder.dirName) ?? [])].sort(
      (a, b) => compareText(a.takenAt, b.takenAt) || compareText(a.id, b.id),
    );
    const first = photos[0];
    if (!first) {
      empty.push(folder);
      continue;
    }
    albums.push({
      id: folder.id,
      dirName: folder.dirName,
      title: folder.title,
      date: folder.date,
      photoIds: photos.map((photo) => photo.id),
      coverId: first.id,
    });
  }
  albums.sort((a, b) => compareText(b.date, a.date) || compareText(a.id, b.id));
  return { albums, empty };
}

export function buildIndex(
  photos: readonly Photo[],
  albums: readonly Album[],
): ChronicleIndex {
  return {
    version: 1,
    photos: [...photos].sort(
      (a, b) => compareText(b.takenAt, a.takenAt) || compareText(a.id, b.id),
    ),
    albums: [...albums],
  };
}

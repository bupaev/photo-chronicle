import { getCollection } from "astro:content";
import { chronicleIndexSchema, type Album, type Photo } from "@/lib/schema";

type Chronicle = { photos: Photo[]; albums: Album[] };

/** Newest first; ties broken by id so the order is stable. */
export function compareByTakenAtDesc(a: Photo, b: Photo): number {
  if (a.takenAt !== b.takenAt) return a.takenAt < b.takenAt ? 1 : -1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

let cached: Promise<Chronicle> | undefined;

/** Built once per build; in dev the content layer reloads when the pipeline rewrites the index. */
function chronicle(): Promise<Chronicle> {
  if (import.meta.env.DEV) return load();
  cached ??= load();
  return cached;
}

async function load(): Promise<Chronicle> {
  const [photoEntries, albumEntries] = await Promise.all([
    getCollection("photos"),
    getCollection("albums"),
  ]);
  // Collection order is not guaranteed, so sort here; this also re-runs the cross-reference
  // checks of the index schema (unknown album, unknown photo, cover not in album).
  const index = chronicleIndexSchema.parse({
    version: 1,
    photos: photoEntries.map((entry) => entry.data),
    albums: albumEntries.map((entry) => entry.data),
  });
  return {
    photos: [...index.photos].sort(compareByTakenAtDesc),
    albums: [...index.albums].sort((a, b) =>
      a.date !== b.date ? (a.date < b.date ? 1 : -1) : a.id < b.id ? -1 : 1,
    ),
  };
}

/** All photos, newest first. */
export async function getPhotos(): Promise<Photo[]> {
  return (await chronicle()).photos;
}

/** All albums, newest first. */
export async function getAlbums(): Promise<Album[]> {
  return (await chronicle()).albums;
}

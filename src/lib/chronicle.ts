import { getCollection } from "astro:content";
import { chronicleIndexSchema, type Album, type Photo, type Story } from "@/lib/schema";

type Chronicle = { photos: Photo[]; albums: Album[]; stories: Story[] };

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
  const [photoEntries, albumEntries, storyEntries] = await Promise.all([
    getCollection("photos"),
    getCollection("albums"),
    getCollection("stories"),
  ]);
  // Collection order is not guaranteed, so sort here; this also re-runs the cross-reference
  // checks of the index schema (unknown album or story, unknown photo, cover not in album).
  const index = chronicleIndexSchema.parse({
    version: 2,
    photos: photoEntries.map((entry) => entry.data),
    albums: albumEntries.map((entry) => entry.data),
    stories: storyEntries.map((entry) => entry.data),
  });
  return {
    photos: [...index.photos].sort(compareByTakenAtDesc),
    albums: [...index.albums].sort(newestFirst),
    stories: [...index.stories].sort(newestFirst),
  };
}

/** Newest date first; ties broken by id. */
function newestFirst(a: { date: string; id: string }, b: { date: string; id: string }) {
  if (a.date !== b.date) return a.date < b.date ? 1 : -1;
  return a.id < b.id ? -1 : 1;
}

/** All photos, newest first. */
export async function getPhotos(): Promise<Photo[]> {
  return (await chronicle()).photos;
}

/** All albums, newest first. */
export async function getAlbums(): Promise<Album[]> {
  return (await chronicle()).albums;
}

/** All stories, newest first. */
export async function getStories(): Promise<Story[]> {
  return (await chronicle()).stories;
}

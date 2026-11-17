import type { APIRoute } from "astro";
import { getAlbums, getPhotos, getStories } from "@/lib/build/chronicle";
import { toSearchRecord } from "@/lib/build/search-record";

/** Every photo as a compact record for the search page, newest first. */
export const GET: APIRoute = async () => {
  const [photos, albums, stories] = await Promise.all([
    getPhotos(),
    getAlbums(),
    getStories(),
  ]);
  const titles = new Map([...albums, ...stories].map((entry) => [entry.id, entry.title]));
  const records = photos.map((photo) =>
    toSearchRecord(photo, titles.get(photo.albumId ?? photo.storyId ?? "")),
  );
  return new Response(JSON.stringify(records), {
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });
};

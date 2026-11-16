import type { APIRoute } from "astro";
import { getAlbums, getStories } from "@/lib/build/chronicle";
import { toCollectionTuples, type PaletteData } from "@/lib/palette/collections";

/** Albums and stories (id, title, photo count) for the command palette, newest first. */
export const GET: APIRoute = async () => {
  const [albums, stories] = await Promise.all([getAlbums(), getStories()]);
  const data: PaletteData = {
    albums: toCollectionTuples(albums),
    stories: toCollectionTuples(stories),
  };
  return new Response(JSON.stringify(data), {
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });
};

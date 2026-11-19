import type { APIRoute, GetStaticPaths } from "astro";
import { getPhotos, getStories } from "@/lib/build/chronicle";
import { storyDownloads, type DownloadFile } from "@/lib/download/file";

type Props = { file: DownloadFile };

/** The files "Download all" of a story's page archives: its photos in the order of its text, each once. */
export const getStaticPaths = (async () => {
  const [stories, photos] = await Promise.all([getStories(), getPhotos()]);
  return stories.map((story) => ({ params: { id: story.id }, props: { file: storyDownloads(story, photos) } }));
}) satisfies GetStaticPaths;

export const GET: APIRoute<Props> = ({ props }) =>
  new Response(JSON.stringify(props.file), {
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });

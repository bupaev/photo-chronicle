import type { APIRoute, GetStaticPaths } from "astro";
import { getPhotos, getStories } from "@/lib/build/chronicle";
import { storyPhotoOrder } from "@/lib/collection/story-order";
import { toContextFile, type ContextFile } from "@/lib/photo/context-data";
import { photoToItem } from "@/lib/build/photo-item";

type Props = { file: ContextFile };

/** The photos of a story in the order they appear in its text, each once. */
export const getStaticPaths = (async () => {
  const [stories, photos] = await Promise.all([getStories(), getPhotos()]);
  const photoById = new Map(photos.map((photo) => [photo.id, photo]));
  return stories.map((story) => ({
    params: { id: story.id },
    props: {
      file: toContextFile(
        story.title,
        storyPhotoOrder(story.blocks).flatMap((id) => {
          const photo = photoById.get(id);
          return photo ? [photoToItem(photo)] : [];
        }),
      ),
    },
  }));
}) satisfies GetStaticPaths;

export const GET: APIRoute<Props> = ({ props }) =>
  new Response(JSON.stringify(props.file), {
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });

import type { APIRoute, GetStaticPaths } from "astro";
import { getTags } from "@/lib/build/chronicle";
import { photoToItem } from "@/lib/build/photo-item";
import { toContextFile, type ContextFile } from "@/lib/photo/context-data";

type Props = { file: ContextFile };

/** The photos of a tag, newest first as on its page, for the photo page's navigation. */
export const getStaticPaths = (async () => {
  return (await getTags()).map((tag) => ({
    params: { id: tag.id },
    props: { file: toContextFile(tag.name, tag.photos.map(photoToItem)) },
  }));
}) satisfies GetStaticPaths;

export const GET: APIRoute<Props> = ({ props }) =>
  new Response(JSON.stringify(props.file), {
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });

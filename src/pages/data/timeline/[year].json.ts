import type { APIRoute, GetStaticPaths } from "astro";
import { getPhotos } from "@/lib/chronicle";
import { photoToItem } from "@/lib/timeline/from-photo";
import { encodeTuple, type TimelineTuple } from "@/lib/timeline/tuples";

type Props = { tuples: TimelineTuple[] };

/** One compact file per year, newest first, for the timeline's progressive loading. */
export const getStaticPaths = (async () => {
  const photos = await getPhotos();
  const byYear = new Map<string, TimelineTuple[]>();
  for (const photo of photos) {
    const year = photo.takenAt.slice(0, 4);
    const tuples = byYear.get(year) ?? [];
    tuples.push(encodeTuple(photoToItem(photo)));
    byYear.set(year, tuples);
  }
  return [...byYear].map(([year, tuples]) => ({ params: { year }, props: { tuples } }));
}) satisfies GetStaticPaths;

export const GET: APIRoute<Props> = ({ props }) =>
  new Response(JSON.stringify(props.tuples), {
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });

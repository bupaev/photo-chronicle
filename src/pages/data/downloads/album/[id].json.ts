import type { APIRoute, GetStaticPaths } from "astro";
import { getAlbums, getPhotos } from "@/lib/build/chronicle";
import { albumDownloads, type DownloadFile } from "@/lib/download/file";

type Props = { file: DownloadFile };

/** The files "Download all" of an album's page archives: the photos that page shows, in its order. */
export const getStaticPaths = (async () => {
  const [albums, photos] = await Promise.all([getAlbums(), getPhotos()]);
  return albums.map((album) => ({ params: { id: album.id }, props: { file: albumDownloads(album, photos) } }));
}) satisfies GetStaticPaths;

export const GET: APIRoute<Props> = ({ props }) =>
  new Response(JSON.stringify(props.file), {
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });

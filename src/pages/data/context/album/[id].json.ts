import type { APIRoute, GetStaticPaths } from "astro";
import { getAlbums, getPhotos } from "@/lib/build/chronicle";
import { toContextFile, type ContextFile } from "@/lib/photo/context-data";
import { photoToItem } from "@/lib/build/photo-item";

type Props = { file: ContextFile };

/** The photos of an album, oldest first as on the album page, for the photo page's navigation. */
export const getStaticPaths = (async () => {
  const [albums, photos] = await Promise.all([getAlbums(), getPhotos()]);
  const photoById = new Map(photos.map((photo) => [photo.id, photo]));
  return albums.map((album) => ({
    params: { id: album.id },
    props: {
      file: toContextFile(
        album.title,
        album.photoIds.flatMap((id) => {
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

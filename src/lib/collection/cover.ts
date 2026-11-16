import { mediaBase, mediaUrl } from "@/lib/media";
import { COVER_SRC_EDGE } from "@/lib/media-spec";
import { photoSrcset, photoVariants } from "@/lib/photo/image";
import type { Photo } from "@/lib/schema";
import { photoAlt, photoToItem } from "@/lib/grid/from-photo";
import { resolveAlt } from "@/lib/grid/item";
import { srcFor, srcsetFor } from "@/lib/grid/markup";

export type ImageAttributes = {
  src: string;
  srcset: string;
  width: number;
  height: number;
  alt: string;
  /** Average colour shown until the image loads, `#rrggbb`. */
  background: string;
};

/** Card image: the grid variants, so the media is shared with the grid. */
export function cardImage(photo: Photo, base: string = mediaBase()): ImageAttributes {
  const item = photoToItem(photo);
  return {
    src: srcFor(item, base),
    srcset: srcsetFor(item, base),
    width: photo.width,
    height: photo.height,
    alt: resolveAlt(item),
    background: `#${item.color}`,
  };
}

/** Large image (photo page variants) for the story cover and the photos of story blocks. */
export function largeImage(photo: Photo, base: string = mediaBase()): ImageAttributes {
  const variants = photoVariants(photo);
  const fallback = variants.find(
    (variant) => Math.max(variant.width, variant.height) >= COVER_SRC_EDGE,
  );
  const chosen = fallback ?? variants.at(-1);
  return {
    src: mediaUrl(chosen?.path ?? photo.variants.jpeg.path, base),
    srcset: photoSrcset(photo, base),
    width: photo.width,
    height: photo.height,
    alt: photoAlt(photo),
    background: `#${photoToItem(photo).color}`,
  };
}

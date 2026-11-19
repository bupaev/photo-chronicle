import type { Photo } from "@/lib/schema";
import { resolveAlt, type GridItem } from "@/lib/grid/item";
import { pathPrefix } from "@/lib/media-spec";
import { thumbhashToHex } from "./thumbhash-color";

/** `<year>/<id>.w<edge>.<hash8>.avif` → hash8. */
function hash8Of(photo: Photo): string {
  const path = photo.variants.avif[0]?.path ?? "";
  return /\.([0-9a-f]{8})\.avif$/.exec(path)?.[1] ?? "";
}

/**
 * Items by photo object. A page asks for the same photo's item many times (grid, strips, search,
 * map, context files) and building one decodes a ThumbHash, so it is built once. Keyed by the
 * object, not the id: the build shares one set of photo objects, and when `astro dev` reloads the
 * index the new objects start with no stale entries.
 */
const items = new WeakMap<Photo, GridItem>();

/** Reduces a photo record to what the timeline renders. */
export function photoToItem(photo: Photo): GridItem {
  const known = items.get(photo);
  if (known) return known;
  const dir = pathPrefix(photo.variants.avif[0]?.path ?? "");
  const item: GridItem = {
    ...(dir === "" ? {} : { dir }),
    id: photo.id,
    width: photo.width,
    height: photo.height,
    hash8: hash8Of(photo),
    color: thumbhashToHex(photo.thumbhash),
    takenAt: photo.takenAt.slice(0, 16),
    alt: photo.alt ?? photo.title ?? photo.description ?? "",
    ...(photo.kind === "video" ? { duration: Math.max(1, Math.round(photo.video.duration)) } : {}),
  };
  items.set(photo, item);
  return item;
}

/** Alt text: the stored one, else title, else description, else "Photo taken on <date>". */
export function photoAlt(photo: Photo): string {
  return resolveAlt(photoToItem(photo));
}

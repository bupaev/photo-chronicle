import type { Photo } from "@/lib/schema";
import { thumbhashToHex } from "@/lib/build/thumbhash-color";
import { resolveAlt, type TimelineItem } from "./item";

/** `<year>/<id>.w<edge>.<hash8>.avif` → hash8. */
function hash8Of(photo: Photo): string {
  const path = photo.variants.avif[0]?.path ?? "";
  return /\.([0-9a-f]{8})\.avif$/.exec(path)?.[1] ?? "";
}

/** Build-time only: reduces a photo record to what the timeline renders. */
export function photoToItem(photo: Photo): TimelineItem {
  return {
    id: photo.id,
    width: photo.width,
    height: photo.height,
    hash8: hash8Of(photo),
    color: thumbhashToHex(photo.thumbhash),
    takenAt: photo.takenAt.slice(0, 16),
    alt: photo.alt ?? photo.title ?? photo.description ?? "",
  };
}

/** Alt text: the stored one, else title, else description, else "Photo taken on <date>". */
export function photoAlt(photo: Photo): string {
  return resolveAlt(photoToItem(photo));
}

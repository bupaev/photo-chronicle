import { mediaBase, mediaUrl } from "@/lib/media";
import { PHOTO_MAX_EDGE } from "@/lib/media-spec";
import type { Photo, Variant } from "@/lib/schema";


const longEdge = (variant: Variant): number => Math.max(variant.width, variant.height);

/** AVIF variants for the photo `srcset`: everything up to the photo page limit (the largest is for zoom only). */
export function photoVariants(photo: Pick<Photo, "variants">): Variant[] {
  const usable = photo.variants.avif.filter(
    (variant) => longEdge(variant) <= PHOTO_MAX_EDGE,
  );
  // A source smaller than every standard size has only its own variant.
  return usable.length > 0 ? usable : photo.variants.avif.slice(0, 1);
}

/** `srcset` with the real pixel widths of the variants. */
export function photoSrcset(
  photo: Pick<Photo, "variants">,
  base: string = mediaBase(),
): string {
  return photoVariants(photo)
    .map((variant) => `${mediaUrl(variant.path, base)} ${variant.width}w`)
    .join(", ");
}

/** The JPEG fallback / social image variant. */
export function photoJpeg(
  photo: Pick<Photo, "variants">,
  base: string = mediaBase(),
): Variant & { url: string } {
  return { ...photo.variants.jpeg, url: mediaUrl(photo.variants.jpeg.path, base) };
}

/** The largest AVIF variant (the zoom edge when the source has it), loaded only when the visitor zooms. */
export function photoZoomVariant(
  photo: Pick<Photo, "variants">,
  base: string = mediaBase(),
): Variant & { url: string } {
  const largest = photo.variants.avif.reduce((best, variant) =>
    longEdge(variant) > longEdge(best) ? variant : best,
  );
  return { ...largest, url: mediaUrl(largest.path, base) };
}

import { mediaBase, mediaUrl } from "@/lib/media";
import type { Photo, Variant } from "@/lib/schema";

/** Longest edge of an AVIF variant that the photo page may reference in `srcset`. */
const MAX_SRCSET_EDGE = 2560;
/** Longest edge of the filmstrip thumbnail. */
const THUMBNAIL_EDGE = 400;

const longEdge = (variant: Variant): number => Math.max(variant.width, variant.height);

/** AVIF variants for the photo `srcset`: everything up to 2560 px (4096 is for zoom only). */
export function photoVariants(photo: Pick<Photo, "variants">): Variant[] {
  const usable = photo.variants.avif.filter(
    (variant) => longEdge(variant) <= MAX_SRCSET_EDGE,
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

/** Filmstrip thumbnail: the 400 px variant, or the smallest one the photo has. */
export function thumbnail(
  photo: Pick<Photo, "variants">,
  base: string = mediaBase(),
): Variant & { url: string } {
  const variants = photo.variants.avif;
  const chosen =
    variants.find((variant) => longEdge(variant) === THUMBNAIL_EDGE) ?? variants[0];
  if (!chosen) throw new Error("A photo without AVIF variants cannot be shown");
  return { ...chosen, url: mediaUrl(chosen.path, base) };
}

/** The largest AVIF variant (4096 px when the source has it), loaded only when the visitor zooms. */
export function photoZoomVariant(
  photo: Pick<Photo, "variants">,
  base: string = mediaBase(),
): Variant & { url: string } {
  const largest = photo.variants.avif.reduce((best, variant) =>
    longEdge(variant) > longEdge(best) ? variant : best,
  );
  return { ...largest, url: mediaUrl(largest.path, base) };
}

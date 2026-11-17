/**
 * The media variant specification, shared by the pipeline (which writes the files) and the site
 * (which builds URLs and `srcset`s for them). Pure: no Node and no DOM, so both can import it.
 * Encoding quality is not part of it; that lives in `pipeline/photo-variants.ts`.
 */

/**
 * Long edges of the AVIF variants, ascending. A variant larger than the source is skipped. Every
 * role below is an explicit value that must be one of these (`media-spec.test.ts`), so adding a
 * size never shifts a role.
 */
export const AVIF_LONG_EDGES = [400, 800, 1600, 2560, 4096] as const;

/** Long edge of the JPEG fallback / social image. */
export const JPEG_LONG_EDGE = 2048;

/** Smallest variant: filmstrip, palette and map thumbnails. */
export const THUMBNAIL_EDGE = 400;
/** `src` fallback of a grid image (the middle of its `srcset`). */
export const GRID_FALLBACK_EDGE = 800;
/** Largest variant a grid or card `srcset` may reference. */
export const GRID_MAX_EDGE = 1600;
/** Smallest variant used as the `src` of a large (cover, story) image. */
export const COVER_SRC_EDGE = 1600;
/** Largest variant the photo page `srcset` may reference. */
export const PHOTO_MAX_EDGE = 2560;
/** Loaded only when the visitor zooms. */
export const ZOOM_EDGE = 4096;

/**
 * Long edges of the AVIF variants emitted for a photo: the standard sizes up to the source, plus
 * the source size itself when it is smaller than the largest standard size.
 */
export function avifLongEdges(width: number, height: number): number[] {
  const source = Math.max(width, height);
  const edges: number[] = AVIF_LONG_EDGES.filter((edge) => edge <= source);
  if (ZOOM_EDGE > source && !edges.includes(source)) edges.push(source);
  return edges.sort((a, b) => a - b);
}

/** The AVIF edges a grid or card `srcset` uses. */
export function gridEdges(width: number, height: number): number[] {
  return avifLongEdges(width, height).filter((edge) => edge <= GRID_MAX_EDGE);
}

/** The AVIF edges the photo page `srcset` uses; a source below every standard size keeps its own. */
export function photoPageEdges(width: number, height: number): number[] {
  const all = avifLongEdges(width, height);
  const usable = all.filter((edge) => edge <= PHOTO_MAX_EDGE);
  return usable.length > 0 ? usable : all.slice(0, 1);
}

/** Scales so that the long edge is exactly `longEdge`; the short edge is rounded. */
export function scaleToLongEdge(
  width: number,
  height: number,
  longEdge: number,
): { width: number; height: number } {
  if (width >= height) {
    return {
      width: longEdge,
      height: Math.max(1, Math.round((height * longEdge) / width)),
    };
  }
  return {
    width: Math.max(1, Math.round((width * longEdge) / height)),
    height: longEdge,
  };
}

/** `<year>/<photoId>.w<longEdge>.<hash8>.<ext>`, relative to the media root. */
export function variantPath(
  year: string,
  photoId: string,
  longEdge: number,
  hash8: string,
  extension: "avif" | "jpg" = "avif",
): string {
  return `${year}/${photoId}.w${longEdge}.${hash8}.${extension}`;
}

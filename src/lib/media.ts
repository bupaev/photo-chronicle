const DEFAULT_MEDIA_BASE = "/media";

/** Long edges of the AVIF variants; mirrors `ENCODING_SETTINGS.avif.sizes` in the pipeline. */
const AVIF_LONG_EDGES = [400, 800, 1600, 2560, 4096] as const;

/** Variants the timeline may reference in `srcset`. */
export const TIMELINE_LONG_EDGES = [400, 800, 1600] as const;

/** Base URL of the media folder without a trailing slash (`PUBLIC_MEDIA_BASE`, default `/media`). */
export function mediaBase(raw: unknown = import.meta.env["PUBLIC_MEDIA_BASE"]): string {
  if (typeof raw !== "string" || raw.trim() === "") return DEFAULT_MEDIA_BASE;
  return raw.trim().replace(/\/+$/, "");
}

/** The one place that turns a pipeline media path (`2026/<id>.w400.<hash>.avif`) into a URL. */
export function mediaUrl(path: string, base: string = mediaBase()): string {
  return `${base}/${path.replace(/^\/+/, "")}`;
}

export function variantPath(
  year: string,
  id: string,
  longEdge: number,
  hash8: string,
  extension: "avif" | "jpg" = "avif",
): string {
  return `${year}/${id}.w${longEdge}.${hash8}.${extension}`;
}

/**
 * Long edges of the AVIF variants the pipeline emits for a photo: the standard sizes up to the
 * source, plus the source size itself when it is smaller than the largest standard size.
 */
export function avifLongEdges(width: number, height: number): number[] {
  const source = Math.max(width, height);
  const edges: number[] = AVIF_LONG_EDGES.filter((edge) => edge <= source);
  const top = AVIF_LONG_EDGES[AVIF_LONG_EDGES.length - 1];
  if (top !== undefined && top > source && !edges.includes(source)) edges.push(source);
  return edges.sort((a, b) => a - b);
}

/** Pixel size of the variant whose long edge is `longEdge` (short edge rounded, as in the pipeline). */
export function variantSize(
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

/** Variants for the timeline `srcset`, with their real pixel widths. */
export function timelineVariants(
  width: number,
  height: number,
): { longEdge: number; width: number }[] {
  return avifLongEdges(width, height)
    .filter((edge) => edge <= (TIMELINE_LONG_EDGES[TIMELINE_LONG_EDGES.length - 1] ?? 0))
    .map((longEdge) => ({ longEdge, width: variantSize(width, height, longEdge).width }));
}

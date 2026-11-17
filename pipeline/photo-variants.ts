/**
 * Photo-specific: the encoding settings (every parameter that changes the output, hashed into the
 * media file names) and the plan of which variants a photo of a given size gets. The sizes
 * themselves come from the media spec shared with the site (`src/lib/media-spec.ts`).
 */
import { createHash } from "node:crypto";
import {
  AVIF_LONG_EDGES,
  JPEG_LONG_EDGE,
  avifLongEdges,
  scaleToLongEdge,
} from "../src/lib/media-spec.ts";

/** Variants up to this long edge are sharpened and get the lower AVIF quality. */
const SMALL_VARIANT_MAX_EDGE = 800;

function avifQualityBySize(): Record<number, number> {
  const quality: Record<number, number> = {};
  for (const edge of AVIF_LONG_EDGES) quality[edge] = edge <= SMALL_VARIANT_MAX_EDGE ? 50 : 55;
  return quality;
}

/**
 * Every encoding parameter lives here; changing any value invalidates all cached media. The
 * variant sizes come from `src/lib/media-spec.ts`; the serialized form (and so `hash8`) is the
 * same as when they were written out here.
 */
export const ENCODING_SETTINGS = {
  avif: {
    /** Long-edge sizes. The largest one is also the "top" variant. */
    sizes: AVIF_LONG_EDGES,
    qualityBySize: avifQualityBySize(),
    /** Quality for a top variant emitted at a non-standard source size. */
    topQuality: 55,
    effort: 4,
  },
  jpeg: {
    longEdge: JPEG_LONG_EDGE,
    quality: 80,
    mozjpeg: true,
    progressive: true,
  },
  sharpen: {
    /** Only variants with a long edge up to this size are sharpened. */
    maxLongEdge: SMALL_VARIANT_MAX_EDGE,
    sigma: 0.6,
  },
} as const;

export type EncodingSettings = typeof ENCODING_SETTINGS;

type VariantFormat = "avif" | "jpeg";

export type VariantPlan = {
  format: VariantFormat;
  longEdge: number;
  width: number;
  height: number;
  quality: number;
  sharpen: boolean;
};

type VariantPlans = {
  avif: VariantPlan[];
  jpeg: VariantPlan;
};

/** Width/height after applying an EXIF orientation value (5-8 are rotated by 90 degrees). */
export function orientedSize(
  width: number,
  height: number,
  orientation: number | undefined,
): { width: number; height: number } {
  const rotated = orientation !== undefined && orientation >= 5 && orientation <= 8;
  return rotated ? { width: height, height: width } : { width, height };
}

function plan(
  format: VariantFormat,
  width: number,
  height: number,
  longEdge: number,
  quality: number,
  settings: EncodingSettings,
): VariantPlan {
  return {
    format,
    longEdge,
    ...scaleToLongEdge(width, height, longEdge),
    quality,
    sharpen: longEdge <= settings.sharpen.maxLongEdge,
  };
}

/**
 * Never upscales: sizes above the source long edge are skipped, but the top AVIF and the JPEG
 * are emitted at source size when the source is smaller than their nominal size.
 */
export function planVariants(
  width: number,
  height: number,
  settings: EncodingSettings = ENCODING_SETTINGS,
): VariantPlans {
  const source = Math.max(width, height);
  const { qualityBySize, topQuality } = settings.avif;
  const avif = avifLongEdges(width, height).map((edge) =>
    plan("avif", width, height, edge, qualityBySize[edge] ?? topQuality, settings),
  );
  const jpegEdge = Math.min(settings.jpeg.longEdge, source);
  return {
    avif,
    jpeg: plan("jpeg", width, height, jpegEdge, settings.jpeg.quality, settings),
  };
}

export function serializeSettings(
  settings: EncodingSettings = ENCODING_SETTINGS,
): string {
  return JSON.stringify(settings);
}

export function hashSettings(settings: EncodingSettings = ENCODING_SETTINGS): string {
  return createHash("sha256").update(serializeSettings(settings)).digest("hex");
}

export function variantExtension(format: VariantFormat): "avif" | "jpg" {
  return format === "avif" ? "avif" : "jpg";
}

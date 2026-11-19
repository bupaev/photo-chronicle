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

type DownloadSettings = { version: number; quality: number; mozjpeg: boolean; progressive: boolean };

const DOWNLOAD_SETTINGS: DownloadSettings = { version: 1, quality: 80, mozjpeg: true, progressive: true };

/**
 * Every encoding parameter that is not a size lives here; changing any value invalidates all
 * cached media. The variant sizes are not a setting: they come from `src/lib/media-spec.ts`, which
 * the site shares, and `planVariants` takes them from there (see `serializeSettings` for how they
 * still count towards `hash8`).
 */
export const ENCODING_SETTINGS = {
  avif: {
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
  /**
   * The download (`<id>.full.<hash8>.jpg`): the source's own size, not resized. It is NOT part of
   * `serializeSettings`, so that changing it renames and regenerates the download only, never a variant;
   * `downloadHash8` hashes it into the download's own name. `version` is for a change of the recipe that
   * no other value shows (the metadata written into it, say).
   */
  download: DOWNLOAD_SETTINGS,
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

/**
 * The text that is hashed into the media file names. The variant sizes are part of it, first in
 * `avif` where they always were, so that a change of the shared sizes renames the media and the
 * serialization of existing media stays byte-identical (a test pins it).
 */
export function serializeSettings(
  settings: EncodingSettings = ENCODING_SETTINGS,
): string {
  // The download has an identity of its own (`downloadHash8`).
  const variantSettings = Object.fromEntries(Object.entries(settings).filter(([key]) => key !== "download"));
  return JSON.stringify({ ...variantSettings, avif: { sizes: AVIF_LONG_EDGES, ...settings.avif } });
}

/** What goes into a download besides the pixels: the capture time of the record (the credit comes from the source bytes). */
type DownloadIdentity = { sourceHash: string; takenAt: string; utcOffset: string | null };

/**
 * The `hash8` of a photo's download: the first 8 hex characters of SHA-256 over the source's hash, the capture
 * time and offset written into the file, and the download settings. Like a variant's it follows the source
 * bytes and the encoding settings; unlike it, it also follows `takenAt`/`utcOffset` because they are inside
 * the file (a corrected capture time renames and rebuilds the download only), and it ignores the variant
 * settings (a change of the AVIF quality leaves it alone). Computed from the stored `sourceHash`, so the
 * source file is not read to know the name.
 */
export function downloadHash8(identity: DownloadIdentity, settings: EncodingSettings = ENCODING_SETTINGS): string {
  const text = JSON.stringify([identity.sourceHash, identity.takenAt, identity.utcOffset, settings.download]);
  return createHash("sha256").update(text).digest("hex").slice(0, 8);
}

export function hashSettings(settings: EncodingSettings = ENCODING_SETTINGS): string {
  return createHash("sha256").update(serializeSettings(settings)).digest("hex");
}

export function variantExtension(format: VariantFormat): "avif" | "jpg" {
  return format === "avif" ? "avif" : "jpg";
}

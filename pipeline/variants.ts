import { createHash } from "node:crypto";

/** Every encoding parameter lives here; changing any value invalidates all cached media. */
export const ENCODING_SETTINGS = {
  avif: {
    /** Long-edge sizes. The largest one is also the "top" variant. */
    sizes: [400, 800, 1600, 2560, 4096],
    qualityBySize: { 400: 50, 800: 50, 1600: 55, 2560: 55, 4096: 55 } as Record<
      number,
      number
    >,
    /** Quality for a top variant emitted at a non-standard source size. */
    topQuality: 55,
    effort: 4,
  },
  jpeg: {
    longEdge: 2048,
    quality: 80,
    mozjpeg: true,
    progressive: true,
  },
  sharpen: {
    /** Only variants with a long edge up to this size are sharpened. */
    maxLongEdge: 800,
    sigma: 0.6,
  },
} as const;

export type EncodingSettings = typeof ENCODING_SETTINGS;

export type VariantFormat = "avif" | "jpeg";

export type VariantPlan = {
  format: VariantFormat;
  longEdge: number;
  width: number;
  height: number;
  quality: number;
  sharpen: boolean;
};

export type VariantPlans = {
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
  const { sizes, qualityBySize, topQuality } = settings.avif;
  const top = Math.max(...sizes);
  const avifEdges: number[] = sizes.filter((size) => size <= source);
  if (top > source && !avifEdges.includes(source)) avifEdges.push(source);
  const avif = [...avifEdges]
    .sort((a, b) => a - b)
    .map((edge) =>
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

/** `<year>/<photoId>.w<longEdge>.<hash8>.<ext>`, relative to the media root. */
export function variantPath(
  year: string,
  photoId: string,
  longEdge: number,
  hash8: string,
  format: VariantFormat,
): string {
  return `${year}/${photoId}.w${longEdge}.${hash8}.${variantExtension(format)}`;
}

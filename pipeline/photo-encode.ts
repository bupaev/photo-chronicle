/**
 * Photo-specific: reading the oriented size of a source JPEG, its ThumbHash, and encoding one
 * variant with sharp. What to encode (sizes, quality) is decided in `photo-variants.ts`.
 */
import sharp from "sharp";
import { rgbaToThumbHash } from "thumbhash";
import { buildExifSegment, injectSegment } from "./exif-segment.ts";
import { ENCODING_SETTINGS, orientedSize } from "./photo-variants.ts";
import type { EncodingSettings, VariantPlan } from "./photo-variants.ts";

type SourceInfo = {
  /** Pixels after applying EXIF orientation. */
  width: number;
  height: number;
};

export async function readSourceInfo(file: string): Promise<SourceInfo> {
  const { width, height, orientation } = await sharp(file).metadata();
  if (!width || !height) throw new Error("cannot determine image size");
  return orientedSize(width, height, orientation);
}

/** Base64 ThumbHash from a 100 px thumbnail of the oriented source. */
export async function createThumbHash(file: string): Promise<string> {
  const { data, info } = await sharp(file)
    .rotate()
    .resize(100, 100, { fit: "inside" })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const hash = rgbaToThumbHash(info.width, info.height, data);
  return Buffer.from(hash).toString("base64");
}

/**
 * Encodes one variant: auto-orient, resize, sRGB, no metadata. sharp drops all metadata
 * (EXIF, XMP, IPTC, GPS, ICC) unless `withMetadata`/`keepMetadata` is called, which it is not.
 */
export async function encodeVariant(
  file: string,
  plan: VariantPlan,
  settings: EncodingSettings = ENCODING_SETTINGS,
): Promise<Buffer> {
  let image = sharp(file)
    .rotate()
    .resize(plan.width, plan.height, { fit: "fill" })
    .toColourspace("srgb");
  if (plan.sharpen) image = image.sharpen({ sigma: settings.sharpen.sigma });
  if (plan.format === "avif") {
    return image
      .avif({
        quality: plan.quality,
        effort: settings.avif.effort,
      })
      .toBuffer();
  }
  return image
    .jpeg({
      quality: plan.quality,
      mozjpeg: settings.jpeg.mozjpeg,
      progressive: settings.jpeg.progressive,
    })
    .toBuffer();
}

/** What a download carries besides the pixels: the capture time of the record and the credit of the source. */
export type DownloadMetadata = {
  /** `2026-09-10T14:31:53`, local wall clock. */
  takenAt: string;
  /** `+01:00`, or null when unknown. */
  utcOffset: string | null;
  artist?: string;
  copyright?: string;
};

export type EncodedDownload = { data: Buffer; width: number; height: number };

/** An EXIF text value: control characters out, trimmed, at most 255 characters; undefined when nothing is left. */
export function exifText(value: string | undefined): string | undefined {
  const text = value?.replace(/[\u0000-\u001f\u007f]+/g, " ").trim().slice(0, 255).trim();
  return text === undefined || text === "" ? undefined : text;
}

/**
 * Encodes a photo's download: the source at its own oriented size (no resize), sRGB, mozjpeg, and exactly
 * this metadata: DateTimeOriginal (and OffsetTimeOriginal when known), Artist and Copyright when the
 * source had them (`exif-segment.ts` writes them; sharp keeps no metadata of its own here, so there is no
 * XMP, IPTC, ICC, GPS, camera, keywords or thumbnail).
 */
export async function encodeDownload(
  file: string,
  metadata: DownloadMetadata,
  settings: EncodingSettings = ENCODING_SETTINGS,
): Promise<EncodedDownload> {
  const artist = exifText(metadata.artist);
  const copyright = exifText(metadata.copyright);
  const { data, info } = await sharp(file)
    .rotate()
    .toColourspace("srgb")
    .jpeg({
      quality: settings.download.quality,
      mozjpeg: settings.download.mozjpeg,
      progressive: settings.download.progressive,
    })
    .toBuffer({ resolveWithObject: true });
  const segment = buildExifSegment({
    width: info.width,
    height: info.height,
    dateTimeOriginal: metadata.takenAt.replace("T", " ").replaceAll("-", ":"),
    ...(metadata.utcOffset === null ? {} : { offsetTimeOriginal: metadata.utcOffset }),
    ...(artist === undefined ? {} : { artist }),
    ...(copyright === undefined ? {} : { copyright }),
  });
  return { data: injectSegment(data, segment), width: info.width, height: info.height };
}

/**
 * Photo-specific: reading the oriented size of a source JPEG, its ThumbHash, and encoding one
 * variant with sharp. What to encode (sizes, quality) is decided in `photo-variants.ts`.
 */
import sharp from "sharp";
import { rgbaToThumbHash } from "thumbhash";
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

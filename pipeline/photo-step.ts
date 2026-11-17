import { stat } from "node:fs/promises";
import { join } from "node:path";
import { photoMetadataSchema } from "../src/lib/schema.ts";
import type { Photo, PhotoMetadata, Variant } from "../src/lib/schema.ts";
import { variantPath } from "../src/lib/media-spec.ts";
import { decideCache, trustedSourceHash, variantPaths } from "./cache.ts";
import type { Cache, CacheEntry, SourceFingerprint } from "./cache.ts";
import type { ExifReader } from "./exif-reader.ts";
import { moveFile, writeFileAtomic } from "./fs-utils.ts";
import type { SourceHashes } from "./hash.ts";
import { METADATA_MAPPING_VERSION, mapMetadata } from "./photo-metadata.ts";
import type { MappingResult } from "./photo-metadata.ts";
import { planVariants, variantExtension } from "./photo-variants.ts";
import type { EncodingSettings, VariantPlan } from "./photo-variants.ts";
import type { SourcePhoto } from "./scan.ts";

/**
 * The per-photo step of the pipeline: given a source file and the cache, decide whether to reuse,
 * refresh the metadata of, or encode the photo, and produce its `Photo` record and cache entry.
 * Everything here is specific to photos (EXIF, ThumbHash, AVIF/JPEG variants); a new media kind
 * gets a step of its own next to this one (see docs/development.md).
 */

/** Where a photo's folder is published: a public album, a story, or nowhere. */
export type Placement = Pick<Photo, "albumId" | "storyId">;

export const NO_PLACEMENT: Placement = { albumId: null };

/** The collaborators a test may want to replace; production uses the real ones. */
export type PhotoDeps = {
  hashSource: (file: string, serializedSettings: string) => Promise<SourceHashes>;
  readSourceInfo: (file: string) => Promise<{ width: number; height: number }>;
  createThumbHash: (file: string) => Promise<string>;
  encodeVariant: (
    file: string,
    plan: VariantPlan,
    settings: EncodingSettings,
  ) => Promise<Buffer>;
};

/** What `processPhoto` needs besides the photo itself; the same for every photo of a run. */
export type PhotoContext = {
  mediaDir: string;
  settings: EncodingSettings;
  settingsJson: string;
  settingsHash: string;
  /** Ignore the cache and the hash fast path. */
  force: boolean;
  cache: Cache;
  exif: ExifReader;
  deps: PhotoDeps;
};

export type PhotoOutcome =
  | {
      kind: "ok";
      photo: Photo;
      entry: CacheEntry;
      mode: "processed" | "reused" | "refreshed";
    }
  | { kind: "failed"; file: string; message: string };

type PhotoParts = {
  source: SourcePhoto;
  placement: Placement;
  sourceHash: string;
  /** Pixels after applying EXIF orientation. */
  size: { width: number; height: number };
  thumbhash: string;
  variants: Photo["variants"];
  metadata: PhotoMetadata;
};

/** The one place a `Photo` record is put together, whichever way its parts were obtained. */
function assemblePhoto(parts: PhotoParts): Photo {
  const { source, placement, size } = parts;
  return {
    id: source.id,
    file: source.file,
    ...placement,
    width: size.width,
    height: size.height,
    aspectRatio: size.width / size.height,
    ...parts.metadata,
    thumbhash: parts.thumbhash,
    sourceHash: parts.sourceHash,
    variants: parts.variants,
  };
}

/** The parts of a cached photo that are kept when only its folder or metadata changes. */
function cachedParts(
  photo: Photo,
): Pick<PhotoParts, "size" | "thumbhash" | "variants" | "metadata"> {
  return {
    size: { width: photo.width, height: photo.height },
    thumbhash: photo.thumbhash,
    variants: photo.variants,
    metadata: photoMetadataSchema.parse(photo),
  };
}

async function fileExists(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isFile();
  } catch {
    return false;
  }
}

async function allExist(root: string, paths: readonly string[]): Promise<boolean> {
  const checks = await Promise.all(paths.map((path) => fileExists(join(root, path))));
  return checks.every(Boolean);
}

async function readMetadata(source: SourcePhoto, exif: ExifReader): Promise<MappingResult> {
  const mapped = mapMetadata(await exif.read(source.absolutePath), source.fileName);
  if (!mapped) {
    throw new Error(
      "no capture time in EXIF and no YYYYMMDD date prefix in the file name",
    );
  }
  return mapped;
}

async function encodeAndWrite(
  source: SourcePhoto,
  plan: VariantPlan,
  year: string,
  hash8: string,
  context: PhotoContext,
): Promise<Variant> {
  const data = await context.deps.encodeVariant(source.absolutePath, plan, context.settings);
  const path = variantPath(
    year,
    source.id,
    plan.longEdge,
    hash8,
    variantExtension(plan.format),
  );
  await writeFileAtomic(join(context.mediaDir, path), data);
  return { width: plan.width, height: plan.height, path, bytes: data.length };
}

/**
 * The one rule about where media lives: a photo's files are in the folder of the year of its
 * capture time, because the site builds grid URLs from `takenAt` (`media.ts`). A refresh keeps the
 * encoded files but may change the capture time; when that changes the year the files are renamed
 * into the new folder (no re-encoding). If this is interrupted the cached paths no longer all
 * exist and the next run encodes the photo again.
 */
async function relocateVariants(
  variants: Photo["variants"],
  year: string,
  mediaDir: string,
): Promise<Photo["variants"]> {
  const move = async <T extends Variant>(variant: T): Promise<T> => {
    if (variant.path.startsWith(`${year}/`)) return variant;
    const path = `${year}/${variant.path.slice(variant.path.indexOf("/") + 1)}`;
    await moveFile(mediaDir, variant.path, path);
    return { ...variant, path };
  };
  return {
    avif: await Promise.all(variants.avif.map(move)),
    jpeg: await move(variants.jpeg),
  };
}

/** Encodes every variant and the placeholder of a photo and assembles its record. */
async function encodePhoto(
  source: SourcePhoto,
  placement: Placement,
  hashes: SourceHashes,
  mapped: MappingResult,
  context: PhotoContext,
): Promise<Photo> {
  const size = await context.deps.readSourceInfo(source.absolutePath);
  const plans = planVariants(size.width, size.height, context.settings);
  const year = mapped.metadata.takenAt.slice(0, 4);
  const encode = (plan: VariantPlan) =>
    encodeAndWrite(source, plan, year, hashes.hash8, context);
  const [thumbhash, avif, jpeg] = await Promise.all([
    context.deps.createThumbHash(source.absolutePath),
    Promise.all(plans.avif.map(encode)),
    encode(plans.jpeg),
  ]);
  return assemblePhoto({
    source,
    placement,
    sourceHash: hashes.sourceHash,
    size,
    thumbhash,
    variants: { avif, jpeg },
    metadata: mapped.metadata,
  });
}

/**
 * Decides what a photo needs and does it. The source file is read only when its size or
 * modification time differs from the cache entry (or `force` is set): otherwise the stored hash
 * stands. A failure is returned, not thrown, so one bad photo does not stop the others.
 */
export async function processPhoto(
  source: SourcePhoto,
  placement: Placement,
  context: PhotoContext,
): Promise<PhotoOutcome> {
  try {
    const info = await stat(source.absolutePath);
    const fingerprint: SourceFingerprint = {
      sourceSize: info.size,
      sourceMtimeMs: info.mtimeMs,
    };
    const entry = context.cache.entries[source.id];
    const trusted = trustedSourceHash(entry, fingerprint, context.force);
    let hashes: SourceHashes | undefined;
    let sourceHash: string;
    if (trusted === undefined) {
      hashes = await context.deps.hashSource(source.absolutePath, context.settingsJson);
      sourceHash = hashes.sourceHash;
    } else {
      sourceHash = trusted;
    }

    const decision = decideCache({
      entry,
      sourceHash,
      settingsHash: context.settingsHash,
      mappingVersion: METADATA_MAPPING_VERSION,
      force: context.force,
      mediaPresent: entry ? await allExist(context.mediaDir, variantPaths(entry.photo)) : false,
    });
    const common = {
      sourceHash,
      settingsHash: context.settingsHash,
      mappingVersion: METADATA_MAPPING_VERSION,
      ...fingerprint,
    };

    if (decision.action === "reuse" && entry) {
      const photo = assemblePhoto({
        source,
        placement,
        sourceHash,
        ...cachedParts(entry.photo),
      });
      return { kind: "ok", photo, entry: { ...entry, ...common, photo }, mode: "reused" };
    }

    const mapped = await readMetadata(source, context.exif);
    if (decision.action === "refresh-metadata" && entry) {
      const kept = cachedParts(entry.photo);
      const photo = assemblePhoto({
        source,
        placement,
        sourceHash,
        ...kept,
        variants: await relocateVariants(
          kept.variants,
          mapped.metadata.takenAt.slice(0, 4),
          context.mediaDir,
        ),
        metadata: mapped.metadata,
      });
      return {
        kind: "ok",
        photo,
        entry: { ...common, photo, warnings: mapped.warnings },
        mode: "refreshed",
      };
    }

    // The media paths carry a hash of the bytes and the settings, so encoding needs the file read
    // even when the stored source hash was trusted (settings changed, media files missing).
    hashes ??= await context.deps.hashSource(source.absolutePath, context.settingsJson);
    const photo = await encodePhoto(source, placement, hashes, mapped, context);
    return {
      kind: "ok",
      photo,
      entry: { ...common, sourceHash: hashes.sourceHash, photo, warnings: mapped.warnings },
      mode: "processed",
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { kind: "failed", file: source.file, message };
  }
}

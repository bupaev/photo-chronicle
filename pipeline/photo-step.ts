import { stat } from "node:fs/promises";
import { join } from "node:path";
import { photoMetadataSchema } from "../src/lib/schema.ts";
import type { Photo, PhotoMetadata, Variant } from "../src/lib/schema.ts";
import { mediaDirPrefix, mediaDiskPath, pathWithoutPrefix, variantPath } from "../src/lib/media-spec.ts";
import { decideCache, trustedSourceHash, variantPaths } from "./cache.ts";
import type { Cache, CacheEntry, SourceFingerprint } from "./cache.ts";
import type { ExifReader } from "./exif-reader.ts";
import { moveFile, writeFileAtomic } from "./fs-utils.ts";
import type { SourceHashes } from "./hash.ts";
import type { PeopleRegistry } from "./people.ts";
import { METADATA_MAPPING_VERSION, NO_FACTS, mapMetadata, stripTags } from "./photo-metadata.ts";
import type { MappingResult, PhotoFacts } from "./photo-metadata.ts";
import { resolveVisibility } from "./visibility.ts";
import type { Container, Resolved } from "./visibility.ts";
import { planVariants, variantExtension } from "./photo-variants.ts";
import type { EncodingSettings, VariantPlan } from "./photo-variants.ts";
import type { SourcePhoto } from "./scan.ts";

/**
 * The per-photo step of the pipeline: given a source file and the cache, decide whether to reuse,
 * refresh the metadata of, or encode the photo, and produce its `Photo` record and cache entry.
 * Everything here is specific to photos (EXIF, ThumbHash, AVIF/JPEG variants); a new media kind
 * gets a step of its own next to this one (see docs/development.md).
 */

/**
 * Where a photo's folder is published: an album, a story, or nowhere, and what the folder's
 * markdown says about who may see it.
 */
export type Placement = Pick<Photo, "albumId" | "storyId"> & { container?: Container };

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
  /** The pipeline output folder: `media/` and `media-private/` are below it. */
  outDir: string;
  people: PeopleRegistry;
  settings: EncodingSettings;
  settingsJson: string;
  settingsHash: string;
  /** Ignore the cache and the hash fast path. */
  force: boolean;
  cache: Cache;
  exif: ExifReader;
  deps: PhotoDeps;
};

/** Disk paths relative to the output folder. */
export type MediaMove = { from: string; to: string };

export type PhotoOutcome =
  | {
      kind: "ok";
      photo: Photo;
      entry: CacheEntry;
      mode: "processed" | "reused" | "refreshed" | "repaired";
      /** Milliseconds spent encoding a video (the rendition, poster and sprite); absent for photos and cached videos. */
      encodeMs?: number;
      /**
       * Renames of already encoded files that this photo's record assumes (`media/` to `media-private/`, another
       * year ...). Not done yet: the run does them when every photo has succeeded, right before the index is
       * written, so that a failed run leaves the media folders as the last good index describes them.
       */
      moves: MediaMove[];
    }
  | { kind: "failed"; file: string; message: string };

export type PhotoParts = {
  source: SourcePhoto;
  placement: Placement;
  sourceHash: string;
  /** Pixels after applying EXIF orientation. */
  size: { width: number; height: number };
  thumbhash: string;
  variants: Photo["variants"];
  metadata: PhotoMetadata;
  facts: PhotoFacts;
  resolved: Resolved;
  people: PeopleRegistry;
};

/**
 * The fields every record has, photo or video: the one place they are put together, whichever way the
 * parts were obtained. A video's poster frame fills `variants` and `thumbhash`, its size is the
 * rendition's displayed size.
 */
export function assembleBase(parts: PhotoParts) {
  const { source, placement, size, facts, resolved, people } = parts;
  const personNames = [...facts.names, ...people.entries.map((entry) => entry.name)];
  const faces = facts.faces.map(({ name, ...rectangle }) => ({
    ...(name === undefined ? {} : { personId: people.idOf(name) }),
    ...rectangle,
  }));
  return {
    id: source.id,
    file: source.file,
    albumId: placement.albumId,
    ...(placement.storyId === undefined ? {} : { storyId: placement.storyId }),
    width: size.width,
    height: size.height,
    aspectRatio: size.width / size.height,
    ...parts.metadata,
    tags: stripTags(facts.keywords, personNames),
    people: resolved.people,
    ...(faces.length === 0 ? {} : { faces }),
    visibility: resolved.visibility,
    visibilityReasons: resolved.reasons,
    thumbhash: parts.thumbhash,
    sourceHash: parts.sourceHash,
    variants: parts.variants,
  };
}

/** The one place a `Photo` record is put together, whichever way its parts were obtained. */
function assemblePhoto(parts: PhotoParts): Photo {
  return { kind: "photo", ...assembleBase(parts) };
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

/** Absolute path of a media file named by an index path (`private/` files are in their own root). */
function diskPath(outDir: string, path: string): string {
  return join(outDir, mediaDiskPath(path));
}

async function fileExists(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isFile();
  } catch {
    return false;
  }
}

async function allExist(outDir: string, paths: readonly string[]): Promise<boolean> {
  const checks = await Promise.all(paths.map((path) => fileExists(diskPath(outDir, path))));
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

/** Where a photo's files go: the audience prefix and the year of its capture time. */
export type Target = { prefix: string; year: string };

export function targetOf(resolved: Resolved, takenAt: string): Target {
  return {
    prefix: mediaDirPrefix(resolved.visibility, resolved.unlistedSlug),
    year: takenAt.slice(0, 4),
  };
}

async function encodeAndWrite(
  source: SourcePhoto,
  plan: VariantPlan,
  target: Target,
  hash8: string,
  context: PhotoContext,
): Promise<Variant> {
  const data = await context.deps.encodeVariant(source.absolutePath, plan, context.settings);
  const path = `${target.prefix}${variantPath(
    target.year,
    source.id,
    plan.longEdge,
    hash8,
    variantExtension(plan.format),
  )}`;
  // The private root holds private photos: its folders are for the owner only. (Public and unlisted
  // files keep the default mode: they are uploaded by rsync, which carries it to the server.)
  await writeFileAtomic(
    diskPath(context.outDir, path),
    data,
    path.startsWith("private/") ? { mode: 0o600, dirMode: 0o700 } : {},
  );
  return { width: plan.width, height: plan.height, path, bytes: data.length };
}

/**
 * Two rules about where media lives. A photo's files are in the folder of the year of its capture
 * time, because the site builds grid URLs from `takenAt` (`media.ts`); and they are under the
 * prefix of its audience: `<year>/` public, `u/<slug>/<year>/` unlisted, and `private/<year>/`
 * (the separate root `media-private/` on disk) private, so that a private file is never in the
 * folder that gets published. A refresh or a reuse keeps the encoded files but the capture time,
 * the album's visibility or the people registry may have changed where they belong; they are
 * then renamed (no re-encoding), by `applyMoves`, once every photo of the run has succeeded. If that
 * is interrupted the cached paths no longer all exist and the next run encodes the photo again.
 */
export function relocateVariants(
  variants: Photo["variants"],
  target: Target,
): { variants: Photo["variants"]; moves: MediaMove[] } {
  const moves: MediaMove[] = [];
  const move = <T extends { path: string }>(variant: T): T => {
    const path = relocatedPath(variant.path, target);
    if (path === variant.path) return variant;
    moves.push({ from: mediaDiskPath(variant.path), to: mediaDiskPath(path) });
    return { ...variant, path };
  };
  return { variants: { avif: variants.avif.map(move), jpeg: move(variants.jpeg) }, moves };
}

/** The path of a media file (`[prefix/]<year>/<file>`) under another audience prefix and year. */
export function relocatedPath(path: string, target: Target): string {
  return `${target.prefix}${target.year}/${pathWithoutPrefix(path).slice(5)}`;
}

async function isFile(path: string): Promise<boolean> {
  return stat(path).then((info) => info.isFile(), () => false);
}

/**
 * Does the renames `relocateVariants` planned (no re-encoding). Every source file is checked first, so
 * that a video, which has many files, is moved whole or not at all; a rename already done (its target
 * is there and its source is not) is skipped, which makes a repeated move safe.
 */
export async function applyMoves(outDir: string, moves: readonly MediaMove[]): Promise<void> {
  const pending: MediaMove[] = [];
  const missing: string[] = [];
  for (const move of moves) {
    if (await isFile(join(outDir, move.from))) pending.push(move);
    else if (!(await isFile(join(outDir, move.to)))) missing.push(move.from);
  }
  if (missing.length > 0) {
    throw new Error(`cannot move media that is missing: ${missing.join(", ")}`);
  }
  for (const { from, to } of pending) await moveFile(outDir, from, to);
}

/** Encodes every variant and the placeholder of a photo and assembles its record. */
async function encodePhoto(
  source: SourcePhoto,
  placement: Placement,
  hashes: SourceHashes,
  mapped: MappingResult,
  resolved: Resolved,
  context: PhotoContext,
): Promise<Photo> {
  const size = await context.deps.readSourceInfo(source.absolutePath);
  const plans = planVariants(size.width, size.height, context.settings);
  const target = targetOf(resolved, mapped.metadata.takenAt);
  const encode = (plan: VariantPlan) =>
    encodeAndWrite(source, plan, target, hashes.hash8, context);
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
    facts: mapped.facts,
    resolved,
    people: context.people,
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
      mediaPresent: entry ? await allExist(context.outDir, variantPaths(entry.photo)) : false,
    });
    const common = {
      sourceHash,
      settingsHash: context.settingsHash,
      mappingVersion: METADATA_MAPPING_VERSION,
      ...fingerprint,
    };

    if (decision.action === "reuse" && entry) {
      const kept = cachedParts(entry.photo);
      const facts = entry.facts ?? NO_FACTS;
      const resolved = resolveVisibility(facts, context.people, placement.container);
      const relocated = relocateVariants(kept.variants, targetOf(resolved, kept.metadata.takenAt));
      const photo = assemblePhoto({
        source,
        placement,
        sourceHash,
        ...kept,
        variants: relocated.variants,
        facts,
        resolved,
        people: context.people,
      });
      return {
        kind: "ok",
        photo,
        entry: { ...entry, ...common, facts, photo },
        mode: "reused",
        moves: relocated.moves,
      };
    }

    const mapped = await readMetadata(source, context.exif);
    const resolved = resolveVisibility(mapped.facts, context.people, placement.container);
    if (decision.action === "refresh-metadata" && entry) {
      const kept = cachedParts(entry.photo);
      const relocated = relocateVariants(kept.variants, targetOf(resolved, mapped.metadata.takenAt));
      const photo = assemblePhoto({
        source,
        placement,
        sourceHash,
        ...kept,
        variants: relocated.variants,
        metadata: mapped.metadata,
        facts: mapped.facts,
        resolved,
        people: context.people,
      });
      return {
        kind: "ok",
        photo,
        entry: { ...common, facts: mapped.facts, photo, warnings: mapped.warnings },
        mode: "refreshed",
        moves: relocated.moves,
      };
    }

    // The media paths carry a hash of the bytes and the settings, so encoding needs the file read
    // even when the stored source hash was trusted (settings changed, media files missing).
    hashes ??= await context.deps.hashSource(source.absolutePath, context.settingsJson);
    const photo = await encodePhoto(source, placement, hashes, mapped, resolved, context);
    return {
      kind: "ok",
      photo,
      entry: {
        ...common,
        sourceHash: hashes.sourceHash,
        facts: mapped.facts,
        photo,
        warnings: mapped.warnings,
      },
      mode: "processed",
      moves: [],
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { kind: "failed", file: source.file, message };
  }
}

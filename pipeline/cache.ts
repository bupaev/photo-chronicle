/**
 * `cache.json`: per photo, what is needed to decide whether it can be reused (hashes, settings,
 * mapping version, size and mtime of the source) and the finished `Photo` record. Pure decisions
 * here; reading and writing the file is the only I/O.
 */
import { readFile } from "node:fs/promises";
import { z } from "zod";
import { cachedPhotoSchema } from "../src/lib/schema.ts";
import type { Photo } from "../src/lib/schema.ts";
import { photoFactsSchema } from "./photo-metadata.ts";

const cacheEntrySchema = z.object({
  sourceHash: z.string(),
  settingsHash: z.string(),
  mappingVersion: z.number().int(),
  photo: cachedPhotoSchema,
  /**
   * What the tags said about people and privacy; absent in caches written before access control
   * (their mapping version is older, so they are refreshed without re-encoding).
   */
  facts: photoFactsSchema.optional(),
  /** Warnings raised when the photo was processed; replayed on every reuse. */
  warnings: z.array(z.string()),
  /**
   * Size and modification time of the source file when `sourceHash` was computed. While both
   * still match, the stored hash is trusted and the file is not read. Absent in caches written
   * before the fast path existed; such entries are hashed once and upgraded.
   */
  sourceSize: z.number().int().nonnegative().optional(),
  sourceMtimeMs: z.number().optional(),
  /**
   * What only a video has. `settingsHash` is its encoding fingerprint; `metadataHash` is the fingerprint of
   * the catalogue values and the mapping, and `source` says where the metadata in `photo` and `facts` came
   * from: a run without the catalogue keeps the values of `catalogue` and holds back `unmatched`.
   */
  video: z
    .object({
      metadataHash: z.string(),
      source: z.enum(["catalogue", "unmatched"]),
    })
    .optional(),
});

const cacheSchema = z.object({
  version: z.literal(1),
  entries: z.record(z.string(), cacheEntrySchema),
});

export type CacheEntry = z.infer<typeof cacheEntrySchema>;
export type Cache = z.infer<typeof cacheSchema>;

function emptyCache(): Cache {
  return { version: 1, entries: {} };
}

/** What the file system says about a source file without reading it. */
export type SourceFingerprint = { sourceSize: number; sourceMtimeMs: number };

/**
 * The cached hash of a source whose size and modification time have not changed, so that the
 * file need not be read again; undefined when the file has to be hashed. `--force` never trusts.
 */
export function trustedSourceHash(
  entry: CacheEntry | undefined,
  fingerprint: SourceFingerprint,
  force: boolean,
): string | undefined {
  if (force || !entry) return undefined;
  const sameFile =
    entry.sourceSize === fingerprint.sourceSize &&
    entry.sourceMtimeMs === fingerprint.sourceMtimeMs;
  return sameFile ? entry.sourceHash : undefined;
}

type CacheDecision =
  | { action: "reuse" }
  | { action: "refresh-metadata" }
  | {
      action: "process";
      reason: "forced" | "new" | "source-changed" | "settings-changed" | "media-missing";
    };

type CacheDecisionInput = {
  entry: CacheEntry | undefined;
  sourceHash: string;
  settingsHash: string;
  mappingVersion: number;
  force: boolean;
  /** Whether every variant file of the cached photo exists on disk. */
  mediaPresent: boolean;
};

export function decideCache(input: CacheDecisionInput): CacheDecision {
  if (input.force) return { action: "process", reason: "forced" };
  if (!input.entry) return { action: "process", reason: "new" };
  if (input.entry.sourceHash !== input.sourceHash) {
    return { action: "process", reason: "source-changed" };
  }
  if (input.entry.settingsHash !== input.settingsHash) {
    return { action: "process", reason: "settings-changed" };
  }
  if (!input.mediaPresent) return { action: "process", reason: "media-missing" };
  // An entry without its facts (one written before they were kept) cannot be reused: with no facts a photo
  // would resolve as public. Its metadata is read again; nothing is re-encoded.
  if (input.entry.mappingVersion !== input.mappingVersion || input.entry.facts === undefined) {
    return { action: "refresh-metadata" };
  }
  return { action: "reuse" };
}

type VideoCacheDecision =
  | { action: "reuse" }
  | { action: "refresh-metadata" }
  | { action: "repair" }
  | {
      action: "encode";
      reason: "forced" | "new" | "source-changed" | "encoding-changed" | "rendition-missing";
    };

type VideoCacheInput = {
  entry: CacheEntry | undefined;
  sourceHash: string;
  /** Fingerprint of the encoding identity (recipe, preset, quality, filters, ffmpeg version). */
  encodingHash: string;
  metadataHash: string;
  force: boolean;
  /** Every rendition file of the cached video exists. */
  renditionPresent: boolean;
  /** The poster variants and the sprite exist (and are not empty). */
  extrasPresent: boolean;
};

/**
 * The three fingerprints of a video. Re-encode: the source or the encoding changed, or the rendition is
 * gone. Repair: the rendition is fine but a poster file or the sprite is missing; they are made again
 * from it. Metadata refresh: only the catalogue values or the mapping changed. Otherwise reuse.
 */
export function decideVideoCache(input: VideoCacheInput): VideoCacheDecision {
  const { entry } = input;
  if (input.force) return { action: "encode", reason: "forced" };
  if (!entry?.video) return { action: "encode", reason: "new" };
  if (entry.sourceHash !== input.sourceHash) return { action: "encode", reason: "source-changed" };
  if (entry.settingsHash !== input.encodingHash) return { action: "encode", reason: "encoding-changed" };
  if (!input.renditionPresent) return { action: "encode", reason: "rendition-missing" };
  if (!input.extrasPresent) return { action: "repair" };
  if (entry.video.metadataHash !== input.metadataHash) return { action: "refresh-metadata" };
  return { action: "reuse" };
}

/** All variant paths of a photo (a video's poster too), relative to the media root; `artifactsOf` has every file (the download is checked on its own, so that a missing one does not re-encode the variants). */
export function variantPaths(photo: Pick<Photo, "variants">): string[] {
  return [
    ...photo.variants.avif.map((variant) => variant.path),
    photo.variants.jpeg.path,
  ];
}

/** A missing, unreadable or outdated cache file is treated as empty. */
export async function loadCache(file: string): Promise<Cache> {
  try {
    const parsed = cacheSchema.safeParse(JSON.parse(await readFile(file, "utf8")));
    return parsed.success ? parsed.data : emptyCache();
  } catch {
    return emptyCache();
  }
}

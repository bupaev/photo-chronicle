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

/** All variant paths of a photo, relative to the media root. */
export function variantPaths(photo: Photo): string[] {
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

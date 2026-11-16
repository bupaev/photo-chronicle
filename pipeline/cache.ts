import { readFile } from "node:fs/promises";
import { z } from "zod";
import { photoSchema } from "../src/lib/schema.ts";
import type { Photo } from "../src/lib/schema.ts";

const cacheEntrySchema = z.object({
  sourceHash: z.string(),
  settingsHash: z.string(),
  mappingVersion: z.number().int(),
  photo: photoSchema,
  /** Warnings raised when the photo was processed; replayed on every reuse. */
  warnings: z.array(z.string()),
});

const cacheSchema = z.object({
  version: z.literal(1),
  entries: z.record(z.string(), cacheEntrySchema),
});

export type CacheEntry = z.infer<typeof cacheEntrySchema>;
export type Cache = z.infer<typeof cacheSchema>;

export function emptyCache(): Cache {
  return { version: 1, entries: {} };
}

export type CacheDecision =
  | { action: "reuse" }
  | { action: "refresh-metadata" }
  | {
      action: "process";
      reason: "forced" | "new" | "source-changed" | "settings-changed" | "media-missing";
    };

export type CacheDecisionInput = {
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
  if (input.entry.mappingVersion !== input.mappingVersion) {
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

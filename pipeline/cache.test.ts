import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { decideCache, decideVideoCache, loadCache, trustedSourceHash } from "./cache.ts";
import type { CacheEntry } from "./cache.ts";

const facts = { names: [], faces: [], privateKeyword: false, keywords: [], regionsUnreadable: false };
const entry = { sourceHash: "a", settingsHash: "s", mappingVersion: 1, facts } as unknown as CacheEntry;
const base = {
  entry,
  sourceHash: "a",
  settingsHash: "s",
  mappingVersion: 1,
  force: false,
  mediaPresent: true,
};

describe("decideCache", () => {
  it("reuses an unchanged photo", () => {
    expect(decideCache(base)).toEqual({ action: "reuse" });
  });

  it("refreshes, and does not reuse, an entry without its facts", () => {
    expect(decideCache({ ...base, entry: { ...entry, facts: undefined } })).toEqual({ action: "refresh-metadata" });
  });

  it("processes new photos", () => {
    expect(decideCache({ ...base, entry: undefined })).toEqual({
      action: "process",
      reason: "new",
    });
  });

  it("processes when the source changed", () => {
    expect(decideCache({ ...base, sourceHash: "b" })).toEqual({
      action: "process",
      reason: "source-changed",
    });
  });

  it("processes when the encoding settings changed", () => {
    expect(decideCache({ ...base, settingsHash: "t" })).toEqual({
      action: "process",
      reason: "settings-changed",
    });
  });

  it("processes when media files are missing", () => {
    expect(decideCache({ ...base, mediaPresent: false })).toEqual({
      action: "process",
      reason: "media-missing",
    });
  });

  it("refreshes metadata only when the mapping version changed", () => {
    expect(decideCache({ ...base, mappingVersion: 2 })).toEqual({
      action: "refresh-metadata",
    });
  });

  it("--force wins over everything", () => {
    expect(decideCache({ ...base, force: true })).toEqual({
      action: "process",
      reason: "forced",
    });
  });
});

describe("trustedSourceHash", () => {
  const stored = {
    ...entry,
    sourceHash: "h",
    sourceSize: 10,
    sourceMtimeMs: 1000.5,
  } as CacheEntry;
  const same = { sourceSize: 10, sourceMtimeMs: 1000.5 };

  it("trusts the stored hash while size and mtime match", () => {
    expect(trustedSourceHash(stored, same, false)).toBe("h");
  });

  it("does not trust a changed size or mtime", () => {
    expect(trustedSourceHash(stored, { ...same, sourceSize: 11 }, false)).toBeUndefined();
    expect(trustedSourceHash(stored, { ...same, sourceMtimeMs: 1001 }, false)).toBeUndefined();
  });

  it("does not trust an entry from before the fast path, a missing entry or --force", () => {
    const legacy = { ...stored, sourceSize: undefined, sourceMtimeMs: undefined } as CacheEntry;
    expect(trustedSourceHash(legacy, same, false)).toBeUndefined();
    expect(trustedSourceHash(undefined, same, false)).toBeUndefined();
    expect(trustedSourceHash(stored, same, true)).toBeUndefined();
  });
});

describe("loadCache after the schema of a photo changed", () => {
  const photo = {
    id: "a",
    file: "a.jpg",
    albumId: null,
    width: 100,
    height: 50,
    aspectRatio: 2,
    takenAt: "2026-01-01T10:00:00",
    utcOffset: null,
    tags: [],
    thumbhash: "AAAA",
    sourceHash: "0".repeat(64),
    variants: {
      avif: [{ width: 100, height: 50, path: "2026/a.w100.abcd1234.avif", bytes: 10 }],
      jpeg: { width: 100, height: 50, path: "2026/a.w100.abcd1234.jpg", bytes: 10 },
    },
  };

  async function load(mutate: (photo: Record<string, unknown>) => void) {
    const dir = await mkdtemp(join(tmpdir(), "chronicle-cache-"));
    try {
      const copy: Record<string, unknown> = structuredClone(photo);
      mutate(copy);
      const file = join(dir, "cache.json");
      await writeFile(
        file,
        JSON.stringify({
          version: 1,
          entries: {
            a: { sourceHash: "0".repeat(64), settingsHash: "s", mappingVersion: 1, photo: copy, warnings: [] },
          },
        }),
      );
      return Object.keys((await loadCache(file)).entries);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }

  it("keeps the entries when the stored photo has every required field", async () => {
    expect(await load(() => undefined)).toEqual(["a"]);
  });

  it("keeps them when only an optional field is missing (the way to add a field)", async () => {
    expect(await load((stored) => delete stored["title"])).toEqual(["a"]);
  });

  it("drops the whole cache when a required field is missing: every photo is encoded again", async () => {
    // What adding a required field to the photo schema does to an existing cache.json.
    expect(await load((stored) => delete stored["thumbhash"])).toEqual([]);
  });
});

describe("decideVideoCache", () => {
  const videoEntry = {
    sourceHash: "a",
    settingsHash: "enc",
    mappingVersion: 4,
    video: { metadataHash: "meta", source: "catalogue" },
  } as unknown as CacheEntry;
  const input = {
    entry: videoEntry,
    sourceHash: "a",
    encodingHash: "enc",
    metadataHash: "meta",
    force: false,
    renditionPresent: true,
    extrasPresent: true,
  };

  it("reuses a video whose three fingerprints and files are intact", () => {
    expect(decideVideoCache(input)).toEqual({ action: "reuse" });
  });

  it("refreshes only the metadata when the catalogue values changed", () => {
    expect(decideVideoCache({ ...input, metadataHash: "other" })).toEqual({ action: "refresh-metadata" });
  });

  it("encodes a new video, and one whose entry has no video part", () => {
    expect(decideVideoCache({ ...input, entry: undefined })).toEqual({ action: "encode", reason: "new" });
    expect(decideVideoCache({ ...input, entry: { ...videoEntry, video: undefined } })).toEqual({ action: "encode", reason: "new" });
  });

  it("encodes again when the source or the encoding changed, or the rendition is gone", () => {
    expect(decideVideoCache({ ...input, sourceHash: "b" })).toEqual({ action: "encode", reason: "source-changed" });
    expect(decideVideoCache({ ...input, encodingHash: "other" })).toEqual({ action: "encode", reason: "encoding-changed" });
    expect(decideVideoCache({ ...input, renditionPresent: false })).toEqual({ action: "encode", reason: "rendition-missing" });
    expect(decideVideoCache({ ...input, force: true })).toEqual({ action: "encode", reason: "forced" });
  });

  it("repairs a missing poster or sprite from the rendition, before refreshing metadata", () => {
    expect(decideVideoCache({ ...input, extrasPresent: false })).toEqual({ action: "repair" });
    expect(decideVideoCache({ ...input, extrasPresent: false, metadataHash: "other" })).toEqual({ action: "repair" });
  });
});

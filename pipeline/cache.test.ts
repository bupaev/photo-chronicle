import { describe, expect, it } from "vitest";
import { decideCache } from "./cache.ts";
import type { CacheEntry } from "./cache.ts";

const entry = { sourceHash: "a", settingsHash: "s", mappingVersion: 1 } as CacheEntry;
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

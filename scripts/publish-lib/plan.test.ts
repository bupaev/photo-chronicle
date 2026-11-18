import { describe, expect, it } from "vitest";
import type { ChronicleIndex } from "../../src/lib/schema.ts";
import { emptyManifest, forbiddenInRollback, parseManifest, planPublish, renderScript } from "./plan.ts";
import type { Manifest } from "./plan.ts";

const SLUG = "AAAAAAAAAAAAAAAAAAAAAA";
const OTHER = "BBBBBBBBBBBBBBBBBBBBBB";

function photo(id: string, visibility: "public" | "unlisted" | "private", slug?: string) {
  const prefix = visibility === "private" ? "private/" : visibility === "unlisted" ? `u/${slug}/` : "";
  const v = { width: 1, height: 1, bytes: 1 };
  return {
    id,
    visibility,
    variants: {
      avif: [{ ...v, path: `${prefix}2026/${id}.w1.aaaaaaa2.avif` }],
      jpeg: { ...v, path: `${prefix}2026/${id}.w1.aaaaaaa2.jpg` },
    },
  };
}
const index = {
  photos: [photo("pub", "public"), photo("now-private", "private"), photo("shared", "unlisted", SLUG)],
} as unknown as ChronicleIndex;

const manifest = (files: Record<string, string>): Manifest => ({ version: 1, recordedAt: "x", files });

describe("planPublish", () => {
  it("uploads new and changed files in the documented order and nothing that is unchanged", () => {
    const prev = manifest({ "index.html": "1", "data/search.json": "1", "same.txt": "1" });
    const next = manifest({
      "index.html": "2",
      "data/search.json": "2",
      "same.txt": "1",
      "photo/pub/index.html": "1",
      "_astro/a.js": "1",
      "media/2026/pub.w1.aaaaaaa2.avif": "size:1",
    });
    expect(planPublish(prev, next, index).upload).toEqual([
      "media/2026/pub.w1.aaaaaaa2.avif",
      "_astro/a.js",
      "photo/pub/index.html",
      "data/search.json",
      "index.html",
    ]);
  });

  it("deletes NOW the page and the old media of a photo that became private, unlisted or was removed", () => {
    const prev = manifest({
      "photo/now-private/index.html": "1",
      "media/2026/now-private.w1.aaaaaaa1.avif": "size:1",
      "media/2026/shared.w1.aaaaaaa1.avif": "size:1",
      "media/2026/gone.w1.aaaaaaa1.avif": "size:1",
      "u/old-section/index.html": "1",
      "data/old.json": "1",
    });
    const plan = planPublish(prev, manifest({}), index);
    expect(plan.deleteLater).toEqual([]);
    expect(plan.deleteNow).toEqual([
      "data/old.json",
      "media/2026/gone.w1.aaaaaaa1.avif",
      "media/2026/now-private.w1.aaaaaaa1.avif",
      "media/2026/shared.w1.aaaaaaa1.avif",
      "photo/now-private/index.html",
      "u/old-section/index.html",
    ]);
  });

  it("lets only superseded immutable assets wait", () => {
    const prev = manifest({
      "_astro/old.js": "1",
      "media/2026/pub.w1.aaaaaaa1.avif": "size:1",
      [`media/u/${SLUG}/2026/shared.w1.aaaaaaa1.avif`]: "size:1",
      [`media/u/${OTHER}/2026/shared.w1.aaaaaaa1.avif`]: "size:1",
    });
    const plan = planPublish(prev, manifest({}), index);
    expect(plan.deleteLater).toEqual(["_astro/old.js", "media/2026/pub.w1.aaaaaaa1.avif", `media/u/${SLUG}/2026/shared.w1.aaaaaaa1.avif`]);
    // A rotated slug leaves the old section's files reachable by the old link: now.
    expect(plan.deleteNow).toEqual([`media/u/${OTHER}/2026/shared.w1.aaaaaaa1.avif`]);
  });

  it("starts from an empty manifest without deleting anything", () => {
    expect(planPublish(emptyManifest(), manifest({ "index.html": "1" }), index)).toEqual({
      upload: ["index.html"],
      deleteNow: [],
      deleteLater: [],
    });
  });
});

describe("rollback check", () => {
  it("refuses to restore paths that are not public any more, and lets superseded assets come back", () => {
    const archived = manifest({
      "photo/now-private/index.html": "1",
      "media/2026/now-private.w1.aaaaaaa1.avif": "size:1",
      "_astro/old.js": "1",
      "index.html": "1",
    });
    const current = manifest({ "index.html": "2" });
    expect(forbiddenInRollback(archived, current, index)).toEqual([
      "media/2026/now-private.w1.aaaaaaa1.avif",
      "photo/now-private/index.html",
    ]);
  });
});

describe("manifest and script", () => {
  it("parses only what it writes", () => {
    expect(parseManifest(JSON.stringify(manifest({ a: "1" }))).files).toEqual({ a: "1" });
    expect(() => parseManifest("{}")).toThrow();
    expect(() => parseManifest(JSON.stringify({ version: 1, recordedAt: "x", files: { a: 1 } }))).toThrow();
  });

  it("renders a dry-run script that deletes before it uploads", () => {
    const script = renderScript({ upload: ["media/2026/a.avif", "index.html"], deleteNow: ["x"], deleteLater: [] });
    expect(script).toContain('DRY="${DRY-echo}"');
    expect(script.indexOf("delete-now.txt")).toBeLessThan(script.indexOf("upload-media.txt"));
    expect(script).toContain("1 media files and 1 other files");
  });
});

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { describeShare } from "../scripts/gate-lib/share-report.ts";
import { dueLater, emptyLater, mergeLater, parseLater } from "../scripts/deploy-lib/later.ts";
import { MEDIA_REL, missingPublicMedia } from "../scripts/deploy-lib/media.ts";
import { buildNeedles, findMediaLeaks, scanText } from "../scripts/leaks.ts";
import { planPublish } from "../scripts/publish-lib/plan.ts";
import type { Manifest } from "../scripts/publish-lib/plan.ts";
import type { ChronicleIndex } from "../src/lib/schema.ts";

/**
 * "One artifact inventory" (docs/video-plan.md): `artifactsOf` lists every file of a record, and every
 * consumer uses it (or the name pattern of `media-spec.ts`) instead of listing files by hand. The first
 * block names each consumer and scans its source; the second calls each with a video, so that a
 * consumer that forgot the rendition or the sprite fails here.
 */

const ROOT = join(import.meta.dirname, "..");
const read = (file: string) => readFileSync(join(ROOT, file), "utf8");

/** Each consumer outside `pipeline/` and what it takes from `media-spec.ts`. */
const CONSUMERS: { name: string; file: string; uses: RegExp }[] = [
  { name: "the share media allowlist (media.json)", file: "scripts/gate-lib/share-report.ts", uses: /\bartifactsOf\b/ },
  { name: "the leak needles and hash exceptions", file: "scripts/leaks.ts", uses: /\bartifactsOf\b/ },
  { name: "the public media folder check of check:leaks", file: "scripts/leaks.ts", uses: /findMediaLeaks[\s\S]*artifactsOf/ },
  { name: "the deploy completeness check (media.ts)", file: "scripts/deploy-lib/media.ts", uses: /\bartifactsOf\b/ },
  { name: "the deploy media pattern (media.ts)", file: "scripts/deploy-lib/media.ts", uses: /\bMEDIA_FILE_TAIL\b/ },
  { name: "the delete-later pattern (later.ts)", file: "scripts/deploy-lib/later.ts", uses: /\bMEDIA_FILE_TAIL\b/ },
  { name: "the publish plan (plan.ts)", file: "scripts/publish-lib/plan.ts", uses: /\bartifactsOf\b/ },
  { name: "the publish plan's name pattern (plan.ts)", file: "scripts/publish-lib/plan.ts", uses: /\bMEDIA_FILE_TAIL\b/ },
];

describe("every consumer of a record's files goes through artifactsOf", () => {
  for (const consumer of CONSUMERS) {
    it(`${consumer.name} (${consumer.file})`, () => {
      expect(read(consumer.file)).toMatch(consumer.uses);
    });
  }

  it("none of them lists variants by hand", () => {
    for (const file of new Set(CONSUMERS.map((consumer) => consumer.file))) {
      expect(read(file), file).not.toMatch(/\.variants\.(?:avif|jpeg)/);
    }
  });

  it("the gate's PHP pattern knows the four name shapes of MEDIA_FILE_TAIL", () => {
    const php = read("gate/lib/shares.php");
    expect(php).toContain("full\\.[0-9a-f]{8}\\.jpg");
    expect(php).toContain("video\\.[0-9a-f]{8}\\.mp4");
    expect(php).toContain("sprite\\.[0-9a-f]{8}\\.jpg");
    expect(read("gate/htaccess")).toMatch(/^AddType video\/mp4 \.mp4$/m);
  });
});

const SLUG = "AAAAAAAAAAAAAAAAAAAAAA";
const v = { width: 1, height: 1, bytes: 1 };

/** A video record: poster variants, rendition and sprite, all under one audience prefix. */
function video(id: string, visibility: "public" | "unlisted" | "private", hash = "abcd1234") {
  const prefix = visibility === "private" ? "private/" : visibility === "unlisted" ? `u/${SLUG}/` : "";
  return {
    kind: "video" as const,
    id,
    visibility,
    visibilityReasons: [],
    people: [],
    variants: {
      avif: [{ ...v, path: `${prefix}2026/${id}.w400.${hash}.avif` }],
      jpeg: { ...v, path: `${prefix}2026/${id}.w2048.${hash}.jpg` },
    },
    video: {
      sources: [{ path: `${prefix}2026/${id}.video.${hash}.mp4` }],
      sprite: { path: `${prefix}2026/${id}.sprite.${hash}.jpg` },
    },
  };
}
const asIndex = (...photos: ReturnType<typeof video>[]) =>
  ({ photos, albums: [], stories: [], people: [] }) as unknown as ChronicleIndex;
const manifest = (...paths: string[]): Manifest => ({ version: 1, recordedAt: "x", files: Object.fromEntries(paths.map((path) => [path, "1"])) });

describe("the consumers handle a video's rendition and sprite", () => {
  it("the deploy patterns accept them", () => {
    for (const rel of ["2026/c.video.abcd1234.mp4", "2026/c.sprite.abcd1234.jpg", "2026/c.w400.abcd1234.avif"]) expect(MEDIA_REL.test(rel), rel).toBe(true);
    for (const rel of ["2026/c.video.abcd1234.jpg", "2026/c.sprite.abcd1234.mp4", "2026/c.video.abcd123.mp4", "2026/.in.c.video.abcd1234.mp4", "2026/c.mp4"]) expect(MEDIA_REL.test(rel), rel).toBe(false);
  });

  it("the completeness check names a missing rendition or sprite, and not a private video's", () => {
    const pub = video("clip", "public");
    const tree = new Set(["media/2026/clip.w400.abcd1234.avif", "media/2026/clip.w2048.abcd1234.jpg"]);
    expect(missingPublicMedia([pub], tree)).toEqual(["media/2026/clip.video.abcd1234.mp4", "media/2026/clip.sprite.abcd1234.jpg"]);
    expect(missingPublicMedia([video("hidden", "private")], new Set())).toEqual([]);
    expect(missingPublicMedia([video("shared", "unlisted")], new Set())).toHaveLength(4);
  });

  it("delete-later waits for an old rendition, and its private copy too", () => {
    const state = mergeLater(
      emptyLater(),
      ["media/2026/clip.video.aaaaaaaa.mp4", "media/2026/clip.sprite.aaaaaaaa.jpg", "media-private/2026/clip.video.aaaaaaaa.mp4", "media-private/2026/clip.sprite.aaaaaaaa.jpg"],
      manifest(),
      new Date(Date.UTC(2026, 10, 1)),
    );
    expect(Object.keys(state.entries)).toHaveLength(4);
    expect(parseLater(JSON.stringify(state))).toEqual(state);
    expect(dueLater(state, manifest(), new Date(Date.UTC(2026, 10, 9)))).toHaveLength(4);
    expect(() => parseLater(JSON.stringify({ version: 1, entries: { "media-private/2026/x.video.aaaaaaaa.jpg": "2026-11-01T00:00:00Z" } }))).toThrow(/not a waiting asset/);
  });

  it("the publish plan: a re-encode is delete-later, a file that is no longer public is delete-now", () => {
    const next = video("clip", "public", "bbbbbbbb");
    const priv = video("secret", "private", "cccccccc");
    const index = asIndex(next, priv);
    const previous = manifest(
      "media/2026/clip.video.aaaaaaaa.mp4", "media/2026/clip.sprite.aaaaaaaa.jpg", "media/2026/clip.w400.aaaaaaaa.avif",
      "media/2026/secret.video.cccccccc.mp4", "media/2026/secret.sprite.cccccccc.jpg",
    );
    const current = manifest("media/2026/clip.video.bbbbbbbb.mp4", "media/2026/clip.sprite.bbbbbbbb.jpg");
    const plan = planPublish(previous, current, index);
    expect(plan.deleteLater).toEqual(["media/2026/clip.sprite.aaaaaaaa.jpg", "media/2026/clip.video.aaaaaaaa.mp4", "media/2026/clip.w400.aaaaaaaa.avif"]);
    expect(plan.deleteNow).toEqual(["media/2026/secret.sprite.cccccccc.jpg", "media/2026/secret.video.cccccccc.mp4"]);
    // An unlisted video that is re-encoded in its own section waits; one moved to another section does not.
    const unlisted = asIndex(video("shared", "unlisted", "bbbbbbbb"));
    const old = manifest(`media/u/${SLUG}/2026/shared.video.aaaaaaaa.mp4`, `media/u/${"B".repeat(22)}/2026/shared.video.aaaaaaaa.mp4`);
    const unlistedPlan = planPublish(old, manifest(), unlisted);
    expect(unlistedPlan.deleteLater).toEqual([`media/u/${SLUG}/2026/shared.video.aaaaaaaa.mp4`]);
    expect(unlistedPlan.deleteNow).toEqual([`media/u/${"B".repeat(22)}/2026/shared.video.aaaaaaaa.mp4`]);
  });

  it("the leak check knows a video's hash and files", () => {
    const index = asIndex(video("secret", "private", "dddddddd"), video("clip", "public", "eeeeeeee"));
    const needles = buildNeedles(index);
    expect(scanText("index.html", "src=x.video.dddddddd.mp4", needles).map((leak) => leak.kind)).toEqual(["photo-hash"]);
    expect(scanText("index.html", "x.sprite.eeeeeeee.jpg", needles)).toEqual([]);
    const files = ["2026/clip.video.eeeeeeee.mp4", "2026/clip.sprite.eeeeeeee.jpg", "2026/secret.video.dddddddd.mp4", "2026/secret.sprite.dddddddd.jpg"];
    expect(findMediaLeaks(files, index, "media").map((leak) => leak.needle)).toEqual(["2026/secret.video.dddddddd.mp4", "2026/secret.sprite.dddddddd.jpg"]);
  });

  it("a share's allowlist: through describeShare, in share-report.test.ts", () => {
    expect(typeof describeShare).toBe("function");
  });
});

/** A photo record: poster variants and a download, all under one audience prefix. */
function still(id: string, visibility: "public" | "unlisted" | "private", hash = "abcd1234", downloadHash = hash) {
  const prefix = visibility === "private" ? "private/" : visibility === "unlisted" ? `u/${SLUG}/` : "";
  return {
    kind: "photo" as const,
    id,
    visibility,
    visibilityReasons: [],
    people: [],
    variants: {
      avif: [{ ...v, path: `${prefix}2026/${id}.w400.${hash}.avif` }],
      jpeg: { ...v, path: `${prefix}2026/${id}.w2048.${hash}.jpg` },
    },
    download: { ...v, path: `${prefix}2026/${id}.full.${downloadHash}.jpg` },
  };
}
const asStills = (...photos: ReturnType<typeof still>[]) =>
  ({ photos, albums: [], stories: [], people: [] }) as unknown as ChronicleIndex;

describe("the consumers handle a photo's download", () => {
  it("the deploy patterns accept it, and only in its own shape", () => {
    expect(MEDIA_REL.test("2026/c.full.abcd1234.jpg")).toBe(true);
    for (const rel of ["2026/c.full.abcd1234.avif", "2026/c.full.abcd1234.mp4", "2026/c.full.abcd123.jpg", "2026/.in.c.full.abcd1234.jpg", "2026/c.full.jpg"]) expect(MEDIA_REL.test(rel), rel).toBe(false);
  });

  it("the completeness check names a missing download, and not a private photo's", () => {
    const tree = new Set(["media/2026/p.w400.abcd1234.avif", "media/2026/p.w2048.abcd1234.jpg"]);
    expect(missingPublicMedia([still("p", "public")], tree)).toEqual(["media/2026/p.full.abcd1234.jpg"]);
    expect(missingPublicMedia([still("hidden", "private")], new Set())).toEqual([]);
    expect(missingPublicMedia([still("shared", "unlisted")], new Set())).toHaveLength(3);
  });

  it("delete-later waits for an old download, public or private", () => {
    const state = mergeLater(emptyLater(), ["media/2026/p.full.aaaaaaaa.jpg", "media-private/2026/p.full.aaaaaaaa.jpg"], manifest(), new Date(Date.UTC(2026, 10, 1)));
    expect(Object.keys(state.entries)).toHaveLength(2);
    expect(dueLater(state, manifest(), new Date(Date.UTC(2026, 10, 9)))).toHaveLength(2);
  });

  it("the publish plan: a download under a new name is delete-later, a private photo's is delete-now", () => {
    const index = asStills(still("p", "public", "aaaaaaaa", "bbbbbbbb"), still("secret", "private", "cccccccc"));
    const previous = manifest("media/2026/p.full.aaaaaaaa.jpg", "media/2026/secret.full.cccccccc.jpg");
    const plan = planPublish(previous, manifest("media/2026/p.full.bbbbbbbb.jpg"), index);
    expect(plan.deleteLater).toEqual(["media/2026/p.full.aaaaaaaa.jpg"]);
    expect(plan.deleteNow).toEqual(["media/2026/secret.full.cccccccc.jpg"]);
    expect(plan.upload).toEqual(["media/2026/p.full.bbbbbbbb.jpg"]);
  });

  it("the leak check knows a private download's hash and file", () => {
    const index = asStills(still("secret", "private", "dddddddd"), still("open", "public", "eeeeeeee"));
    const needles = buildNeedles(index);
    expect(scanText("index.html", "src=x.full.dddddddd.jpg", needles).map((leak) => leak.kind)).toEqual(["photo-hash"]);
    expect(scanText("index.html", "x.full.eeeeeeee.jpg", needles)).toEqual([]);
    expect(findMediaLeaks(["2026/open.full.eeeeeeee.jpg", "2026/secret.full.dddddddd.jpg"], index, "media").map((leak) => leak.needle)).toEqual(["2026/secret.full.dddddddd.jpg"]);
  });

  it("a share's allowlist lists a private photo's download", () => {
    const album = { id: "closed", dirName: "closed", title: "closed", date: "2026-01-01", photoIds: ["secret"], coverId: "secret", visibility: "private", type: "event" };
    const index = { ...asStills(still("secret", "private", "dddddddd")), albums: [album] } as unknown as ChronicleIndex;
    expect(describeShare(index, "album", "closed").privateMedia).toContain("2026/secret.full.dddddddd.jpg");
  });
});

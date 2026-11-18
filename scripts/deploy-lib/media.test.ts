import { describe, expect, it } from "vitest";
import { MEDIA_REL, missingPublicMedia, planMedia } from "./media.ts";

const set = (...items: string[]) => new Set(items);
const A = "2026/a.w800.aaaaaaaa.avif";
const A2 = "2026/a.w800.bbbbbbbb.avif";

describe("planMedia", () => {
  it("public to private: a move, which is also the privacy deletion", () => {
    expect(planMedia(set(`media/${A}`, "index.html"), set("index.html"), set(), set(A))).toEqual({ toPrivate: [A], toPublic: [], privateLater: [] });
  });

  it("works when no private record exists yet", () => {
    expect(planMedia(set(`media/${A}`), set(), null, set(A)).toPrivate).toEqual([A]);
  });

  it("private to public: a move, and the private copy does not wait", () => {
    expect(planMedia(set(), set(`media/${A}`), set(A), set())).toEqual({ toPrivate: [], toPublic: [A], privateLater: [] });
  });

  it("private to public cannot be told without a private record", () => {
    expect(planMedia(set(), set(`media/${A}`), null, set())).toEqual({ toPrivate: [], toPublic: [], privateLater: [] });
  });

  it("a re-export with a new hash is not a move: the old private file waits, the new one is uploaded", () => {
    expect(planMedia(set(), set(), set(A), set(A2))).toEqual({ toPrivate: [], toPublic: [], privateLater: [`media-private/${A}`] });
    expect(planMedia(set(`media/${A}`), set(), set(), set(A2))).toEqual({ toPrivate: [], toPublic: [], privateLater: [] });
  });

  it("a deleted photo: its private file waits for the retention period", () => {
    expect(planMedia(set(), set(), set(A), set())).toEqual({ toPrivate: [], toPublic: [], privateLater: [`media-private/${A}`] });
  });

  it("an unchanged state changes nothing", () => {
    expect(planMedia(set(`media/${A2}`), set(`media/${A2}`), set(A), set(A))).toEqual({ toPrivate: [], toPublic: [], privateLater: [] });
  });

  it("ignores names that are not media files", () => {
    expect(planMedia(set("media/2026/x.txt", "media/u/AAAAAAAAAAAAAAAAAAAAAA/2026/a.w1.aaaaaaaa.avif"), set(), set(), set("2026/x.txt", "../2026/a.w1.aaaaaaaa.avif")).toPrivate).toEqual([]);
    expect(MEDIA_REL.test(A)).toBe(true);
    expect(MEDIA_REL.test("2026/a/b.w1.aaaaaaaa.avif")).toBe(false);
  });
});

describe("missingPublicMedia", () => {
  const photo = (visibility: string, path: string) => ({ visibility, variants: { avif: [{ path }], jpeg: { path: `${path}.jpg` } } });
  it("lists the published files the tree lacks, and ignores private photos", () => {
    const photos = [photo("public", "2026/a"), photo("unlisted", "u/x/2026/b"), photo("private", "private/2026/c")];
    expect(missingPublicMedia(photos, new Set(["media/2026/a", "media/2026/a.jpg", "media/u/x/2026/b"]))).toEqual(["media/u/x/2026/b.jpg"]);
    expect(missingPublicMedia(photos, new Set())).toHaveLength(4);
  });
});

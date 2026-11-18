import { describe, expect, it } from "vitest";
import { buildNeedles, scanShareText, scanText, shareNeedles } from "./leaks.ts";
import type { ChronicleIndex } from "../src/lib/schema.ts";

const SLUG = "AAAAAAAAAAAAAAAAAAAAAA";
const variant = { width: 1, height: 1, bytes: 1 };
function photo(id: string, hash: string, visibility: "public" | "unlisted" | "private", slug?: string) {
  const prefix = visibility === "private" ? "private/" : visibility === "unlisted" ? `u/${slug}/` : "";
  return {
    id, visibility, visibilityReasons: [], people: [],
    variants: { avif: [{ ...variant, path: `${prefix}2026/${id}.w1.${hash}.avif` }], jpeg: { ...variant, path: `${prefix}2026/${id}.w1.${hash}.jpg` } },
  };
}
const make = (...photos: ReturnType<typeof photo>[]) =>
  ({ photos, albums: [], stories: [], people: [{ id: "ada-testova", name: "Ada Testova", public: false }] }) as unknown as ChronicleIndex;

describe("hashes shared by several photos", () => {
  // The same bytes: one copy is unlisted in a section, another is private.
  const index = make(photo("copy-unlisted", "99999999", "unlisted", SLUG), photo("copy-private", "99999999", "private"));
  const needles = buildNeedles(index);

  it("lets the hash stand in the section that owns one of the copies", () => {
    expect(scanText(`u/${SLUG}/index.html`, "img 99999999 here", needles)).toEqual([]);
  });

  it("still flags it everywhere else", () => {
    expect(scanText("index.html", "img 99999999 here", needles).map((leak) => leak.kind)).toEqual(["photo-hash"]);
  });

  it("is order-independent", () => {
    const reversed = buildNeedles(make(photo("copy-private", "99999999", "private"), photo("copy-unlisted", "99999999", "unlisted", SLUG)));
    expect(scanText(`u/${SLUG}/index.html`, "99999999", reversed)).toEqual([]);
  });
});

describe("share needles", () => {
  const index = make(photo("shown", "11111111", "private"), photo("hidden", "22222222", "private"), photo("pub", "33333333", "public"));
  const needles = buildNeedles(index);
  const own = shareNeedles(needles, index.photos.filter((entry) => entry.id === "shown"));

  it("allows the shown photo and nothing else that is not public", () => {
    expect(scanShareText("a.html", "shown 11111111 /media/private/2026/shown.w1.11111111.avif", own, [])).toEqual([]);
    expect(scanShareText("a.html", "hidden", own, []).map((leak) => leak.kind)).toEqual(["photo-id"]);
    expect(scanShareText("a.html", "x.w1.22222222.avif", own, []).map((leak) => leak.kind)).toEqual(["photo-hash"]);
  });

  it("flags a person's name, other share ids and the private folder", () => {
    expect(scanShareText("a.html", "Ada Testova", own, []).map((leak) => leak.kind)).toEqual(["person-name"]);
    expect(scanShareText("a.html", "/s/k9NkWBaxXkC-T2hFfg81ag", own, ["k9NkWBaxXkC-T2hFfg81ag"]).map((leak) => leak.kind)).toEqual(["share-id"]);
    expect(scanShareText("a.html", "/private/2026/x /media-private/", own, []).map((leak) => leak.kind)).toEqual(["private-media-path"]);
  });
});

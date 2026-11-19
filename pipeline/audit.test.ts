import { describe, expect, it } from "vitest";
import {
  ACCESS_POLICY_VERSION,
  INDEX_FORMAT_VERSION,
  type ChronicleIndex,
} from "../src/lib/schema.ts";
import { auditCollections } from "./audit.ts";

const variant = { width: 1, height: 1, bytes: 1 };
const photo = (id: string, visibility: "public" | "unlisted" | "private") => ({
  kind: "photo" as const,
  id,
  file: `${id}.jpg`,
  albumId: null,
  width: 1,
  height: 1,
  aspectRatio: 1,
  takenAt: "2026-01-01T10:00:00",
  utcOffset: null,
  tags: [],
  people: [],
  visibility,
  visibilityReasons: [],
  thumbhash: "AAAA",
  sourceHash: "0".repeat(64),
  download: { ...variant, path: `2026/${id}.full.abcd1234.jpg` },
  variants: {
    avif: [{ ...variant, path: `2026/${id}.w1.abcd1234.avif` }],
    jpeg: { ...variant, path: `2026/${id}.w1.abcd1234.jpg` },
  },
});
const header = (id: string, photoIds: string[], visibility: "public" | "unlisted" | "private" = "public") => ({
  id,
  dirName: id,
  title: id,
  date: "2026-01-01",
  photoIds,
  coverId: photoIds[0] ?? "",
  visibility,
});

function index(partial: Partial<ChronicleIndex>): ChronicleIndex {
  return { version: INDEX_FORMAT_VERSION, accessPolicy: ACCESS_POLICY_VERSION, photos: [], albums: [], stories: [], people: [], ...partial };
}

describe("auditCollections", () => {
  it("warns about non-public photos of public albums and stories, listing them", () => {
    const warnings = auditCollections(
      index({
        photos: [photo("a", "public"), photo("b", "private"), photo("c", "unlisted")],
        albums: [{ ...header("album-1", ["a", "b", "c"]), type: "event" }],
        stories: [{ ...header("story-1", ["a", "b"]), blocks: [] }],
      }),
    );
    expect(warnings).toEqual([
      "album album-1: 2 non-public photo(s) left out: b, c",
      "story story-1: 1 non-public photo(s) left out: b",
    ]);
  });

  it("says when an album has nothing public left", () => {
    const warnings = auditCollections(
      index({
        photos: [photo("a", "private")],
        albums: [{ ...header("album-1", ["a"]), type: "event" }],
      }),
    );
    expect(warnings).toEqual(["album album-1: no public photos, left out of the site"]);
  });

  it("lets an unlisted album show its unlisted photos and ignores private albums", () => {
    const warnings = auditCollections(
      index({
        photos: [photo("a", "unlisted"), photo("b", "private")],
        albums: [
          { ...header("album-1", ["a", "b"], "unlisted"), unlistedSlug: "S".repeat(22), type: "event" },
          { ...header("album-2", ["b"], "private"), type: "event" },
        ],
      }),
    );
    expect(warnings).toEqual(["album album-1: 1 non-public photo(s) left out: b"]);
  });
});

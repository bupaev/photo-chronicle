import { describe, expect, it } from "vitest";
import type { Photo } from "../src/lib/schema.ts";
import { buildAlbums, buildIndex } from "./albums.ts";
import type { AlbumFolder } from "./scan.ts";

const variant = { width: 1, height: 1, path: "2026/x.w1.abcd1234.avif", bytes: 1 };

const photo = (id: string, takenAt: string, albumId: string | null = null): Photo => ({
  id,
  file: `${id}.jpg`,
  albumId,
  width: 1,
  height: 1,
  aspectRatio: 1,
  takenAt,
  utcOffset: null,
  tags: [],
  thumbhash: "AAAA",
  sourceHash: "0".repeat(64),
  variants: { avif: [variant], jpeg: { ...variant, path: "2026/x.w1.abcd1234.jpg" } },
});

const folder = (dirName: string, id: string, date: string): AlbumFolder => ({
  id,
  dirName,
  title: id,
  date,
});

describe("buildAlbums", () => {
  it("orders photos by takenAt ascending and covers with the first", () => {
    const folders = [folder("f", "a-2026-01-01", "2026-01-01")];
    const photos = new Map([
      [
        "f",
        [
          photo("late", "2026-01-01T12:00:00", "a-2026-01-01"),
          photo("early", "2026-01-01T08:00:00", "a-2026-01-01"),
        ],
      ],
    ]);
    const { albums } = buildAlbums(folders, photos);
    expect(albums[0]?.photoIds).toEqual(["early", "late"]);
    expect(albums[0]?.coverId).toBe("early");
  });

  it("sorts albums by date descending and drops empty ones", () => {
    const folders = [
      folder("old", "old-2026-01-01", "2026-01-01"),
      folder("new", "new-2026-06-01", "2026-06-01"),
      folder("none", "none-2026-03-01", "2026-03-01"),
    ];
    const photos = new Map([
      ["old", [photo("o", "2026-01-01T00:00:00", "old-2026-01-01")]],
      ["new", [photo("n", "2026-06-01T00:00:00", "new-2026-06-01")]],
    ]);
    const { albums, empty } = buildAlbums(folders, photos);
    expect(albums.map((a) => a.id)).toEqual(["new-2026-06-01", "old-2026-01-01"]);
    expect(empty.map((f) => f.dirName)).toEqual(["none"]);
  });
});

describe("buildIndex", () => {
  it("sorts photos by takenAt descending, then id", () => {
    const index = buildIndex(
      [
        photo("b", "2026-01-01T10:00:00"),
        photo("a", "2026-01-01T10:00:00"),
        photo("c", "2026-02-01T10:00:00"),
      ],
      [],
    );
    expect(index.photos.map((p) => p.id)).toEqual(["c", "a", "b"]);
    expect(index.version).toBe(1);
  });
});

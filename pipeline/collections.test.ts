import { describe, expect, it } from "vitest";
import { chronicleIndexSchema, INDEX_FORMAT_VERSION, type Photo } from "../src/lib/schema.ts";
import {
  buildCollections,
  buildIndex,
  createPhotoLookup,
  parseCollections,
} from "./collections.ts";
import type { ParsedCollection } from "./collections.ts";
import type { AlbumFolder } from "./scan.ts";

const variant = { width: 1, height: 1, path: "2026/x.w1.abcd1234.avif", bytes: 1 };

const photo = (id: string, takenAt: string): Photo => ({
  kind: "photo",
  id,
  file: `${id}.jpg`,
  albumId: null,
  width: 1,
  height: 1,
  aspectRatio: 1,
  takenAt,
  utcOffset: null,
  tags: [],
  people: [],
  visibility: "public",
  visibilityReasons: [],
  thumbhash: "AAAA",
  sourceHash: "0".repeat(64),
  variants: { avif: [variant], jpeg: { ...variant, path: "2026/x.w1.abcd1234.jpg" } },
  download: { ...variant, path: "2026/x.full.abcd1234.jpg" },
});

/** A video record: its poster frame fills the variants like a photo's. */
const video = (id: string, takenAt: string): Photo => ({
  ...photo(id, takenAt),
  kind: "video",
  video: {
    duration: 12.4,
    sources: [
      { path: `2026/${id}.video.abcd1234.mp4`, type: "video/mp4", codec: "avc1", width: 1, height: 1, bytes: 1 },
    ],
    sprite: {
      path: `2026/${id}.sprite.abcd1234.jpg`,
      columns: 3,
      rows: 3,
      frames: 9,
      cellWidth: 480,
      cellHeight: 480,
      times: [0.7, 2, 3.4, 4.8, 6.2, 7.6, 9, 10.3, 11.7],
    },
    hasAudio: true,
  },
});

const collection = (
  dirName: string,
  overrides: Partial<ParsedCollection> = {},
): ParsedCollection => ({
  kind: "album",
  id: `${dirName}-2026-01-01`,
  dirName,
  file: `${dirName}/album.md`,
  type: "event",
  title: dirName,
  date: "2026-01-01",
  mainPhotos: [],
  body: "",
  visibility: "public",
  ...overrides,
});

const folder = (dirName: string, markdownFile: string | null = "a.md"): AlbumFolder => ({
  dirName,
  title: "Folder title",
  date: "2026-02-03",
  markdownFile,
});

describe("parseCollections", () => {
  it("takes id, title and date from the front matter, falling back to the folder date", () => {
    const { collections, errors } = parseCollections([
      { folder: folder("f1"), text: "---\ntitle: Зимний день\n---\nText" },
      {
        folder: folder("f2"),
        text: "---\ntitle: Dated\ndate: 2025-12-31\ntype: story\n---\n",
      },
    ]);
    expect(errors).toEqual([]);
    expect(collections.map((c) => [c.id, c.kind])).toEqual([
      ["zimniy-den-2026-02-03", "album"],
      ["dated-2025-12-31", "story"],
    ]);
  });

  it("reports unusable files as errors and unknown keys as warnings", () => {
    const result = parseCollections([
      { folder: folder("f1"), text: "no front matter" },
      { folder: folder("f2"), text: "---\nsubtitle: x\n---\n" },
      { folder: folder("f3"), text: "---\ntitle: A\ntype: gallery\n---\n" },
      {
        folder: folder("f4"),
        text: "---\ntitle: A\nmood: sunny\ncoordinates: abc\n---\n",
      },
    ]);
    expect(result.errors).toHaveLength(3);
    expect(result.errors[1]).toContain("title");
    expect(result.collections).toHaveLength(1);
    expect(result.warnings.join("\n")).toContain('unknown front matter key "mood"');
    expect(result.warnings.join("\n")).toContain("coordinates");
  });

  it("reads main-photos as a name or a list and ISO dates as text", () => {
    const { collections } = parseCollections([
      {
        folder: folder("f1"),
        text: "---\ntitle: A\ndate: 2023-04-09\nmain-photos: 20230418-DSC00240\ncoordinates: 43.650011,51.150011\n---\n",
      },
      {
        folder: folder("f2"),
        text: "---\ntitle: B\nmain-photos:\n  - x.jpg\n  - y.jpg\n---\n",
      },
    ]);
    expect(collections[0]?.date).toBe("2023-04-09");
    expect(collections[0]?.mainPhotos).toEqual(["20230418-DSC00240"]);
    expect(collections[0]?.coordinates).toEqual({ lat: 43.650011, lon: 51.150011 });
    expect(collections[1]?.mainPhotos).toEqual(["x.jpg", "y.jpg"]);
  });
});

describe("createPhotoLookup", () => {
  it("matches file names with or without extension, ignoring case", () => {
    const lookup = createPhotoLookup(["20260910-dsc00012"]);
    expect(lookup("20260910-DSC00012.JPG")).toBe("20260910-dsc00012");
    expect(lookup("20260910-DSC00012")).toBe("20260910-dsc00012");
    expect(lookup("missing.jpg")).toBeUndefined();
  });
});

describe("buildCollections", () => {
  it("orders photos by takenAt ascending and covers with the first", () => {
    const photos = new Map([
      [
        "f",
        [photo("late", "2026-01-01T12:00:00"), photo("early", "2026-01-01T08:00:00")],
      ],
    ]);
    const { albums } = buildCollections([collection("f")], photos);
    expect(albums[0]?.photoIds).toEqual(["early", "late"]);
    expect(albums[0]?.coverId).toBe("early");
  });

  it("uses the first existing main photo and warns when none exists", () => {
    const photos = new Map([
      ["f", [photo("a", "2026-01-01T08:00:00"), photo("b", "2026-01-01T09:00:00")]],
    ]);
    const chosen = buildCollections(
      [collection("f", { mainPhotos: ["x.jpg", "B.jpg"] })],
      photos,
    );
    expect(chosen.albums[0]?.coverId).toBe("b");
    expect(chosen.warnings).toEqual([]);
    const missing = buildCollections(
      [collection("f", { mainPhotos: ["x.jpg"] })],
      photos,
    );
    expect(missing.albums[0]?.coverId).toBe("a");
    expect(missing.warnings).toHaveLength(1);
  });

  it("lets a video be the cover, by main-photos or as the first item, through its poster", () => {
    const photos = new Map([
      ["f", [video("clip", "2026-01-01T08:00:00"), photo("still", "2026-01-01T09:00:00")]],
    ]);
    const first = buildCollections([collection("f")], photos);
    expect(first.albums[0]?.coverId).toBe("clip");
    const chosen = buildCollections([collection("f", { mainPhotos: ["clip.mp4"] })], photos);
    expect(chosen.albums[0]?.coverId).toBe("clip");
    expect(chosen.warnings).toEqual([]);

    // The index accepts it.
    const index = chronicleIndexSchema.parse(buildIndex([...(photos.get("f") ?? [])], chosen.albums, []));
    const cover = index.photos.find((entry) => entry.id === index.albums[0]?.coverId);
    expect(cover?.kind).toBe("video");
  });

  it("sorts by date descending, drops empty folders and renders descriptions", () => {
    const photos = new Map([
      ["old", [photo("o", "2026-01-01T00:00:00")]],
      ["new", [photo("n", "2026-06-01T00:00:00")]],
    ]);
    const { albums, empty } = buildCollections(
      [
        collection("old"),
        collection("new", {
          date: "2026-06-01",
          id: "new-2026-06-01",
          body: "Hello **bold**",
        }),
        collection("none"),
      ],
      photos,
    );
    expect(albums.map((a) => a.id)).toEqual(["new-2026-06-01", "old-2026-01-01"]);
    expect(albums[0]?.descriptionHtml).toBe("<p>Hello <strong>bold</strong></p>");
    expect(albums[1]?.descriptionHtml).toBeUndefined();
    expect(empty.map((c) => c.dirName)).toEqual(["none"]);
  });

  it("builds a story with blocks and keeps it out of the albums", () => {
    const photos = new Map([["s", [photo("one", "2026-01-01T00:00:00")]]]);
    const built = buildCollections(
      [
        collection("s", {
          kind: "story",
          type: "story",
          body: "Intro\n\n![[one.jpg]]\n",
        }),
      ],
      photos,
    );
    expect(built.albums).toEqual([]);
    expect(built.stories[0]?.blocks.map((block) => block.kind)).toEqual([
      "prose",
      "layout",
    ]);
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
      [],
    );
    expect(index.photos.map((p) => p.id)).toEqual(["c", "a", "b"]);
    expect(index.version).toBe(INDEX_FORMAT_VERSION);
  });
});

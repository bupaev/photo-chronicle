import { describe, expect, it } from "vitest";
import {
  ACCESS_POLICY_VERSION,
  INDEX_FORMAT_VERSION,
  type ChronicleIndex,
  type PhotoRecord,
} from "../../src/lib/schema.ts";
import { describeReasons, describeShare } from "./share-report.ts";

type Visibility = "public" | "unlisted" | "private";

function photo(id: string, visibility: Visibility, reasons: string[] = [], extra: Partial<PhotoRecord> = {}): PhotoRecord {
  const prefix = visibility === "private" ? "private/" : visibility === "unlisted" ? `u/${"S".repeat(22)}/` : "";
  const v = { width: 1, height: 1, bytes: 1 };
  return {
    kind: "photo", id, file: `${id}.jpg`, albumId: null, width: 1, height: 1, aspectRatio: 1, takenAt: "2026-01-01T10:00:00", utcOffset: null,
    tags: [], people: [], visibility, visibilityReasons: reasons, thumbhash: "AAAA", sourceHash: "0".repeat(64),
    variants: {
      avif: [{ ...v, path: `${prefix}2026/${id}.w400.abcd1234.avif` }, { ...v, path: `${prefix}2026/${id}.w800.abcd1234.avif` }],
      jpeg: { ...v, path: `${prefix}2026/${id}.w2048.abcd1234.jpg` },
    },
    download: { ...v, path: `${prefix}2026/${id}.full.abcd1234.jpg` },
    ...extra,
  };
}

const header = (id: string, photoIds: string[], visibility: Visibility) => ({
  id, dirName: id, title: id, date: "2026-01-01", photoIds, coverId: photoIds[0] ?? "", visibility,
});

const index: ChronicleIndex = {
  version: INDEX_FORMAT_VERSION,
  accessPolicy: ACCESS_POLICY_VERSION,
  photos: [
    photo("a1", "private", ["album:closed"]),
    photo("a2", "private", ["keyword", "album:closed"]),
    photo("a3", "private", ["person:boris-primerov", "person:ada-testova"]),
    photo("a4", "public"),
    photo("a5", "unlisted", [], { albumId: "closed" }),
    photo("loose", "private", ["needs-review"]),
    photo("open", "public"),
  ],
  albums: [
    { ...header("closed", ["a1", "a2", "a3", "a4", "a5"], "private"), type: "event" },
    { ...header("public-album", ["open"], "public"), type: "event" },
  ],
  stories: [],
  people: [],
};

describe("describeShare", () => {
  it("counts the private photos of a shared album by reason, with no names", () => {
    const report = describeShare(index, "album", "closed");
    expect(report).toMatchObject({ sharedPhotos: 4, privatePhotos: 3, alreadyPublic: false });
    // a photo with two reasons counts once for each, and a person's id never appears
    expect(report.byReason).toEqual({ album: 2, keyword: 1, person: 1 });
    expect(JSON.stringify(report.byReason)).not.toMatch(/boris|ada/);
  });

  it("leaves out photos that have an unlisted link, counts them, and refuses an unlisted target", () => {
    const report = describeShare(index, "album", "closed");
    expect(report).toMatchObject({ leftOutUnlisted: 1, sharedPhotos: 4 });
    expect(report.privateMedia.join()).not.toContain("a5");
    expect(() => describeShare({ ...index, albums: index.albums.map((a) => (a.id === "closed" ? { ...a, visibility: "unlisted", unlistedSlug: "S".repeat(22) } : a)) }, "album", "closed")).toThrow(/already has its unlisted link/);
    expect(() => describeShare(index, "photo", "a5")).toThrow(/already has its unlisted link/);
  });

  it("lists the private media of the whole share view, relative to the private root, and nothing else", () => {
    const files = describeShare(index, "album", "closed").privateMedia;
    expect(files).toEqual(
      ["a1", "a2", "a3"].flatMap((id) => [`2026/${id}.full.abcd1234.jpg`, `2026/${id}.w2048.abcd1234.jpg`, `2026/${id}.w400.abcd1234.avif`, `2026/${id}.w800.abcd1234.avif`]),
    );
    expect(files.join()).not.toMatch(/a4|a5|open|private\//);
    // A shared photo brings its own files only; the public site's private photos are none.
    expect(describeShare(index, "photo", "loose").privateMedia).toHaveLength(4);
  });

  it("includes the rendition and the sprite of a private video, and nothing of a public one", () => {
    const attach = (id: string, prefix: string): Partial<PhotoRecord> =>
      ({
        kind: "video",
        download: undefined,
        video: {
          duration: 5, hasAudio: false,
          sources: [{ path: `${prefix}2026/${id}.video.abcd1234.mp4`, type: "video/mp4", codec: "avc1", width: 1, height: 1, bytes: 1 }],
          sprite: { path: `${prefix}2026/${id}.sprite.abcd1234.jpg`, columns: 3, rows: 3, frames: 9, cellWidth: 2, cellHeight: 2, times: [] },
        },
      }) as unknown as Partial<PhotoRecord>;
    const withVideos: ChronicleIndex = {
      ...index,
      photos: [photo("clip", "private", ["keyword"], attach("clip", "private/")), photo("pubclip", "public", [], attach("pubclip", ""))],
      albums: [{ ...header("vids", ["clip", "pubclip"], "private"), type: "event" }],
    };
    const files = describeShare(withVideos, "album", "vids").privateMedia;
    expect(files).toContain("2026/clip.video.abcd1234.mp4");
    expect(files).toContain("2026/clip.sprite.abcd1234.jpg");
    expect(files.join()).not.toContain("pubclip");
  });

  it("says when what is shared is already public, and when nothing in it is private", () => {
    const report = describeShare(index, "album", "public-album");
    expect(report).toMatchObject({ alreadyPublic: true, privatePhotos: 0, privateMedia: [] });
    expect(describeShare(index, "photo", "open").alreadyPublic).toBe(true);
    expect(describeShare(index, "photo", "loose")).toMatchObject({ alreadyPublic: false, privatePhotos: 1, byReason: { "needs-review": 1 } });
  });

  it("refuses a target that does not exist", () => {
    expect(() => describeShare(index, "album", "nope")).toThrow(/does not exist/);
    expect(() => describeShare(index, "story", "closed")).toThrow(/does not exist/);
  });
});

describe("describeReasons", () => {
  it("says it in words, without a name", () => {
    const text = describeReasons({ person: 2, album: 1 });
    expect(text).toBe("1 because of their album being private, 2 because of people who are not on the allowlist");
  });
});

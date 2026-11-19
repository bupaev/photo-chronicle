import { describe, expect, it } from "vitest";
import { publicView, shareView, unlistedSections } from "../src/lib/audience.ts";
import { albumDownloads, storyDownloads } from "../src/lib/download/file.ts";
import {
  ACCESS_POLICY_VERSION,
  INDEX_FORMAT_VERSION,
  type Album,
  type ChronicleIndex,
  type Photo,
  type PhotoRecord,
  type Story,
  type VideoRecord,
} from "../src/lib/schema.ts";
import { buildNeedles, scanText } from "./leaks.ts";

/**
 * The files "Download all" fetches (`/data/downloads/...`) are made from the audience filter's view,
 * so they cannot name a file the visitor may not have, and the leak scan reads them like any other
 * file of the build. Both are shown here on one small fictitious index: public photos and a clip,
 * private ones, and an unlisted album with a section of its own.
 */

const SLUG = "Sx3_q-Zk0AbCdEfGhIjKlM";
type Visibility = "public" | "unlisted" | "private";

const prefixOf = (visibility: Visibility) =>
  visibility === "private" ? "private/" : visibility === "unlisted" ? `u/${SLUG}/` : "";

function base(id: string, visibility: Visibility, extra: Partial<PhotoRecord> = {}): PhotoRecord {
  const prefix = prefixOf(visibility);
  const variant = { width: 1, height: 1, bytes: 1 };
  return {
    kind: "photo",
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
    visibilityReasons: visibility === "private" ? ["keyword"] : [],
    thumbhash: "AAAA",
    sourceHash: "0".repeat(64),
    variants: {
      avif: [{ ...variant, path: `${prefix}2026/${id}.w1.${hash(id)}.avif` }],
      jpeg: { ...variant, path: `${prefix}2026/${id}.w1.${hash(id)}.jpg` },
    },
    download: { ...variant, bytes: 1000, path: `${prefix}2026/${id}.full.${hash(id)}.jpg` },
    ...extra,
  };
}

/** A distinct hash8 per photo id. */
function hash(id: string): string {
  return [...id].reduce((sum, char) => sum * 31 + char.charCodeAt(0), 7).toString(16).padStart(8, "0").slice(-8);
}

function clip(id: string, visibility: Visibility, extra: Partial<PhotoRecord> = {}): VideoRecord {
  const record = Object.fromEntries(Object.entries(base(id, visibility, extra)).filter(([name]) => name !== "download")) as Omit<
    PhotoRecord,
    "download"
  >;
  const prefix = prefixOf(visibility);
  return {
    ...record,
    kind: "video",
    video: {
      duration: 3,
      sources: [
        { path: `${prefix}2026/${id}.video.${hash(id)}.mp4`, type: "video/mp4", codec: "avc1", width: 2, height: 2, bytes: 5000 },
      ],
      sprite: {
        path: `${prefix}2026/${id}.sprite.${hash(id)}.jpg`,
        columns: 3,
        rows: 3,
        frames: 9,
        cellWidth: 1,
        cellHeight: 1,
        times: Array<number>(9).fill(0),
      },
      hasAudio: false,
    },
  };
}

const header = (id: string, photoIds: string[], visibility: Visibility = "public") => ({
  id,
  dirName: id,
  title: id,
  date: "2026-01-01",
  photoIds,
  coverId: photoIds[0] ?? "",
  visibility,
});
const album = (id: string, photoIds: string[], visibility: Visibility = "public"): Album => ({
  ...header(id, photoIds, visibility),
  type: "event",
  ...(visibility === "unlisted" ? { unlistedSlug: SLUG } : {}),
});
const cell = (photoId: string) => ({ kind: "photo", photoId, widthPercent: 50 }) as const;
const photosOf: Photo[] = [
  base("pub-a", "public"),
  base("secret-b", "private"),
  clip("clip-c", "public"),
  base("pub-d", "public"),
  clip("secret-clip-e", "private"),
  base("hid-f", "unlisted"),
  base("secret-g", "private"),
];
const index: ChronicleIndex = {
  version: INDEX_FORMAT_VERSION,
  accessPolicy: ACCESS_POLICY_VERSION,
  photos: photosOf,
  albums: [
    album("open", ["pub-a", "secret-b", "clip-c", "pub-d", "secret-clip-e"]),
    album("hidden", ["hid-f", "secret-g"], "unlisted"),
  ],
  stories: [
    {
      ...header("tale", ["pub-d", "secret-b", "clip-c"]),
      blocks: [
        { kind: "layout", rows: [{ cells: [cell("clip-c"), cell("secret-b")] }] },
        { kind: "layout", rows: [{ cells: [cell("pub-d"), cell("clip-c")] }] },
      ],
    } satisfies Story,
  ],
  people: [],
};

const ids = (file: { items: [string, string, number][] }) => file.items.map(([id]) => id);

describe("the downloads files follow the audience filter", () => {
  it("public: only public items, photos as JPEG and videos as MP4, in the page's order", () => {
    const view = publicView(index);
    const [openAlbum] = view.albums;
    const [tale] = view.stories;
    if (!openAlbum || !tale) throw new Error("fixture");
    const albumFile = albumDownloads(openAlbum, view.photos);
    expect(ids(albumFile)).toEqual(["pub-a", "clip-c", "pub-d"]);
    expect(albumFile.items.map(([, path]) => path.replace(/^.*\./, ""))).toEqual(["jpg", "mp4", "jpg"]);
    expect(ids(storyDownloads(tale, view.photos))).toEqual(["clip-c", "pub-d"]);
    const text = JSON.stringify([albumFile, storyDownloads(tale, view.photos)]);
    expect(text).not.toMatch(/secret|private\/|hid-f|u\//);
  });

  it("share: the shared album's private items come too, an unlisted one never", () => {
    const view = shareView(index, { kind: "album", id: "open" });
    const shared = view.albums.find((entry) => entry.id === "open");
    if (!shared) throw new Error("fixture");
    expect(ids(albumDownloads(shared, view.photos))).toEqual(["pub-a", "secret-b", "clip-c", "pub-d", "secret-clip-e"]);
    expect(JSON.stringify(albumDownloads(shared, view.photos))).not.toMatch(/hid-f|secret-g|u\//);
  });

  it("an unlisted section: its own items, not the private ones", () => {
    const [section] = unlistedSections(index);
    if (section?.kind !== "album") throw new Error("fixture");
    const file = albumDownloads(section.collection, section.photos);
    expect(ids(file)).toEqual(["hid-f"]);
    expect(file.items[0]?.[1]).toBe(`u/${SLUG}/2026/hid-f.full.${hash("hid-f")}.jpg`);
  });
});

describe("the leak scan reads the downloads files", () => {
  const needles = buildNeedles(index);
  const view = publicView(index);
  const [openAlbum] = view.albums;
  if (!openAlbum) throw new Error("fixture");
  const publicFile = JSON.stringify(albumDownloads(openAlbum, view.photos));

  it("passes the public album's file and flags a private item that got into it", () => {
    expect(scanText("data/downloads/album/open.json", publicFile, needles)).toEqual([]);
    // The filter's album lists public ids only; the unfiltered one is what a buggy endpoint would have used.
    const unfiltered = index.albums[0];
    if (!unfiltered) throw new Error("fixture");
    const withPrivate = JSON.stringify(albumDownloads(unfiltered, photosOf));
    const kinds = scanText("data/downloads/album/open.json", withPrivate, needles).map((leak) => leak.kind);
    expect(kinds).toContain("photo-id");
    expect(kinds).toContain("photo-hash");
    expect(kinds).toContain("private-media-path");
  });

  it("lets an unlisted section's file name its own items at its own path, and nowhere else", () => {
    const [section] = unlistedSections(index);
    if (section?.kind !== "album") throw new Error("fixture");
    const file = JSON.stringify(albumDownloads(section.collection, section.photos));
    expect(scanText(`data/downloads/u/${SLUG}.json`, file, needles)).toEqual([]);
    expect(scanText("data/downloads/album/open.json", file, needles).map((leak) => leak.kind)).toContain("photo-id");
    expect(scanText("data/downloads/u/AAAAAAAAAAAAAAAAAAAAAA.json", file, needles).map((leak) => leak.kind)).toContain("unlisted-slug");
  });
});

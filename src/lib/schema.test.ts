import { describe, expect, it } from "vitest";
import { variantPaths } from "../../pipeline/cache";
import { artifactsOf } from "./media-spec";
import {
  ACCESS_POLICY_VERSION,
  cachedPhotoSchema,
  chronicleIndexSchema,
  INDEX_FORMAT_VERSION,
  type ChronicleIndex,
  type Photo,
  type PhotoRecord,
  type VideoAttachment,
  type VideoRecord,
} from "./schema";

const variant = (path: string) => ({ width: 1, height: 1, bytes: 1, path });

const photo = (id: string): PhotoRecord => ({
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
  visibility: "public",
  visibilityReasons: [],
  thumbhash: "AAAA",
  sourceHash: "0".repeat(64),
  variants: {
    avif: [variant(`2026/${id}.w400.abcd1234.avif`), variant(`2026/${id}.w800.abcd1234.avif`)],
    jpeg: variant(`2026/${id}.w2048.abcd1234.jpg`),
  },
  download: variant(`2026/${id}.full.abcd1234.jpg`),
});

const withoutDownload = (record: PhotoRecord) =>
  Object.fromEntries(Object.entries(record).filter(([name]) => name !== "download")) as Omit<PhotoRecord, "download">;

const video = (id: string): VideoRecord => ({
  ...withoutDownload(photo(id)),
  kind: "video",
  video: {
    duration: 12.4,
    sources: [
      {
        path: `2026/${id}.video.abcd1234.mp4`,
        type: "video/mp4",
        codec: "avc1",
        width: 1920,
        height: 1080,
        bytes: 1000,
      },
    ],
    sprite: {
      path: `2026/${id}.sprite.abcd1234.jpg`,
      columns: 3,
      rows: 3,
      frames: 9,
      cellWidth: 480,
      cellHeight: 270,
      times: [0.7, 2, 3.4, 4.8, 6.2, 7.6, 9, 10.3, 11.7],
    },
    hasAudio: true,
  },
});

const index = (photos: Photo[]): ChronicleIndex => ({
  version: INDEX_FORMAT_VERSION,
  accessPolicy: ACCESS_POLICY_VERSION,
  photos,
  albums: [],
  stories: [],
  people: [],
});

/** A copy of an object without one key (the schema must refuse the result). */
function without(value: object, key: string): Photo {
  return Object.fromEntries(Object.entries(value).filter(([name]) => name !== key)) as Photo;
}

/** Round trip through JSON, as the pipeline writes and the site reads it. */
const roundTrip = (value: unknown) => chronicleIndexSchema.safeParse(JSON.parse(JSON.stringify(value)));

describe("index records", () => {
  it("round-trips a photo and a video, keeping their kind", () => {
    const original = index([photo("still"), video("clip")]);
    const parsed = roundTrip(original);
    expect(parsed.success).toBe(true);
    expect(parsed.data).toEqual(original);
    expect(parsed.data?.photos.map((entry) => entry.kind)).toEqual(["photo", "video"]);
  });

  it("is format 4 and refuses the previous format with a message that says what to do", () => {
    expect(INDEX_FORMAT_VERSION).toBe(4);
    expect(ACCESS_POLICY_VERSION).toBe(2);
    const old = roundTrip({ ...index([photo("still")]), version: 2 });
    expect(old.success).toBe(false);
    expect(old.error?.issues[0]?.message).toContain('run "pnpm pipeline" again');
  });

  it("refuses a record without a kind, or a video without its attachment", () => {
    expect(roundTrip(index([without(photo("still"), "kind")])).success).toBe(false);
    expect(roundTrip(index([without(video("clip"), "video")])).success).toBe(false);
  });

  it("requires a photo's download, in the photo's own folder and audience, and gives a video none", () => {
    expect(roundTrip(index([without(photo("still"), "download")])).success).toBe(false);
    expect(roundTrip(index([photo("still")])).success).toBe(true);
    const wrongName = { ...photo("still"), download: variant("2026/still.w400.abcd1234.jpg") };
    expect(roundTrip(index([wrongName])).success).toBe(false);
    const wrongYear = { ...photo("still"), download: variant("2025/still.full.abcd1234.jpg") };
    expect(roundTrip(index([wrongYear])).success).toBe(false);
    const wrongAudience = { ...photo("still"), download: variant("private/2026/still.full.abcd1234.jpg") };
    expect(roundTrip(index([wrongAudience])).success).toBe(false);
    expect(roundTrip(index([video("clip")])).success).toBe(true);
  });

  it("refuses a video with no source, a too short duration or sprite times out of range", () => {
    const clip = video("clip");
    const bad = (change: Partial<VideoAttachment>): VideoRecord => ({
      ...clip,
      video: { ...clip.video, ...change },
    });
    expect(roundTrip(index([bad({ sources: [] })])).success).toBe(false);
    expect(roundTrip(index([bad({ duration: 0.05, sprite: { ...clip.video.sprite, times: Array(9).fill(0) } })])).success).toBe(false);
    expect(roundTrip(index([bad({ duration: 0.1, sprite: { ...clip.video.sprite, times: Array(9).fill(0.1) } })])).success).toBe(true);
    expect(roundTrip(index([bad({ sprite: { ...clip.video.sprite, times: [...clip.video.sprite.times.slice(0, 8), 12.5] } })])).success).toBe(false);
    expect(roundTrip(index([bad({ sprite: { ...clip.video.sprite, times: [-0.1, ...clip.video.sprite.times.slice(1)] } })])).success).toBe(false);
    expect(roundTrip(index([bad({ sprite: { ...clip.video.sprite, times: clip.video.sprite.times.slice(1) } })])).success).toBe(false);
    expect(roundTrip(index([bad({ sprite: { ...clip.video.sprite, columns: 4 as 3 } })])).success).toBe(false);
  });

  it("refuses video files of the wrong name, year or audience folder", () => {
    const clip = video("clip");
    const moved = (path: string): VideoRecord => ({
      ...clip,
      video: { ...clip.video, sources: [{ ...clip.video.sources[0]!, path }] },
    });
    expect(roundTrip(index([moved("2026/clip.w400.abcd1234.mp4")])).success).toBe(false);
    expect(roundTrip(index([moved("2025/clip.video.abcd1234.mp4")])).success).toBe(false);
    expect(roundTrip(index([moved("private/2026/clip.video.abcd1234.mp4")])).success).toBe(false);
  });

  it("keeps a private video's files in the private folder", () => {
    const clip = video("clip");
    const priv: VideoRecord = {
      ...clip,
      visibility: "private",
      variants: {
        avif: clip.variants.avif.map((entry) => ({ ...entry, path: `private/${entry.path}` })),
        jpeg: { ...clip.variants.jpeg, path: `private/${clip.variants.jpeg.path}` },
      },
      video: {
        ...clip.video,
        sources: clip.video.sources.map((source) => ({ ...source, path: `private/${source.path}` })),
        sprite: { ...clip.video.sprite, path: `private/${clip.video.sprite.path}` },
      },
    };
    expect(roundTrip(index([priv])).success).toBe(true);
    expect(roundTrip(index([{ ...priv, visibility: "public" }])).success).toBe(false);
  });
});

describe("the pipeline cache's record", () => {
  it("reads a cached photo written before `kind` existed as a photo, without encoding it again", () => {
    const parsed = cachedPhotoSchema.safeParse(JSON.parse(JSON.stringify(without(photo("still"), "kind"))));
    expect(parsed.success).toBe(true);
    expect(parsed.data?.kind).toBe("photo");
  });

  it("reads a cached photo that has no download yet, and keeps one that has", () => {
    const parsed = cachedPhotoSchema.parse(JSON.parse(JSON.stringify(without(photo("still"), "download"))));
    expect(parsed.kind === "photo" && parsed.download).toBeUndefined();
    expect(cachedPhotoSchema.parse(JSON.parse(JSON.stringify(photo("still"))))).toEqual(photo("still"));
  });

  it("round-trips a video", () => {
    expect(cachedPhotoSchema.parse(JSON.parse(JSON.stringify(video("clip"))))).toEqual(video("clip"));
  });
});

describe("artifactsOf on index records", () => {
  it("returns for a photo its variants and its download", () => {
    const still = photo("still");
    expect(artifactsOf(still).map((artifact) => artifact.path)).toEqual([
      ...variantPaths(still),
      "2026/still.full.abcd1234.jpg",
    ]);
    expect(artifactsOf(still).map((artifact) => artifact.role)).toEqual(["avif", "avif", "jpeg", "download"]);
  });

  it("returns for a video the poster files, the rendition and the sprite", () => {
    const clip = video("clip");
    expect(artifactsOf(clip).map((artifact) => artifact.path)).toEqual([
      ...variantPaths(clip),
      "2026/clip.video.abcd1234.mp4",
      "2026/clip.sprite.abcd1234.jpg",
    ]);
  });
});

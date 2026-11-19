import { describe, expect, it } from "vitest";
import {
  AVIF_LONG_EDGES,
  COVER_SRC_EDGE,
  GRID_FALLBACK_EDGE,
  GRID_MAX_EDGE,
  JPEG_LONG_EDGE,
  MEDIA_FILE_TAIL,
  PHOTO_MAX_EDGE,
  SPRITE_LONG_EDGE,
  THUMBNAIL_EDGE,
  ZOOM_EDGE,
  artifactsOf,
  downloadPath,
  isDownloadPath,
  gridEdges,
  mediaDiskPath,
  mediaRootOf,
  photoPageEdges,
  spriteGeometry,
  spritePath,
  variantPath,
  videoRenditionPath,
} from "./media-spec";


describe("media spec", () => {
  it("pins the variant sizes that existing media files were named with", () => {
    expect([...AVIF_LONG_EDGES]).toEqual([400, 800, 1600, 2560, 4096]);
    expect(JPEG_LONG_EDGE).toBe(2048);
  });

  it("names the roles", () => {
    expect([THUMBNAIL_EDGE, GRID_FALLBACK_EDGE, GRID_MAX_EDGE]).toEqual([400, 800, 1600]);
    expect([COVER_SRC_EDGE, PHOTO_MAX_EDGE, ZOOM_EDGE]).toEqual([1600, 2560, 4096]);
  });

  it("gives every role one of the AVIF sizes and keeps the roles in a sensible order", () => {
    const roles = [
      THUMBNAIL_EDGE,
      GRID_FALLBACK_EDGE,
      GRID_MAX_EDGE,
      COVER_SRC_EDGE,
      PHOTO_MAX_EDGE,
      ZOOM_EDGE,
    ];
    for (const role of roles) expect(AVIF_LONG_EDGES as readonly number[]).toContain(role);
    expect(THUMBNAIL_EDGE).toBe(AVIF_LONG_EDGES[0]);
    expect(ZOOM_EDGE).toBe(AVIF_LONG_EDGES.at(-1));
    expect(THUMBNAIL_EDGE).toBeLessThan(GRID_FALLBACK_EDGE);
    expect(GRID_FALLBACK_EDGE).toBeLessThanOrEqual(GRID_MAX_EDGE);
    expect(GRID_MAX_EDGE).toBeLessThanOrEqual(COVER_SRC_EDGE);
    expect(COVER_SRC_EDGE).toBeLessThan(PHOTO_MAX_EDGE);
    expect(PHOTO_MAX_EDGE).toBeLessThan(ZOOM_EDGE);
    expect(AVIF_LONG_EDGES.length).toBeGreaterThanOrEqual(5);
  });

  it("limits grid and photo page edges", () => {
    expect(gridEdges(4096, 2731)).toEqual([400, 800, 1600]);
    expect(photoPageEdges(4096, 2731)).toEqual([400, 800, 1600, 2560]);
    expect(photoPageEdges(300, 200)).toEqual([300]);
  });

  it("writes media paths", () => {
    expect(variantPath("2026", "a", 2048, "abcd1234", "jpg")).toBe("2026/a.w2048.abcd1234.jpg");
  });
});

describe("video artifact names", () => {
  it("name the rendition and the sprite like a variant, with the shared hash8", () => {
    expect(videoRenditionPath("2026", "clip-1", "abcd1234")).toBe("2026/clip-1.video.abcd1234.mp4");
    expect(spritePath("2026", "clip-1", "abcd1234")).toBe("2026/clip-1.sprite.abcd1234.jpg");
  });
});

describe("spriteGeometry", () => {
  it("makes landscape cells with a 480 px long edge", () => {
    expect(SPRITE_LONG_EDGE).toBe(480);
    expect(spriteGeometry(1920, 1080)).toEqual({ cellWidth: 480, cellHeight: 270 });
    expect(spriteGeometry(3, 2)).toEqual({ cellWidth: 480, cellHeight: 320 });
    expect(spriteGeometry(480, 480)).toEqual({ cellWidth: 480, cellHeight: 480 });
  });

  it("makes portrait cells with a 480 px long edge", () => {
    expect(spriteGeometry(1080, 1920)).toEqual({ cellWidth: 270, cellHeight: 480 });
  });

  it("scales small sources up to the same long edge and keeps the sizes even", () => {
    expect(spriteGeometry(320, 180)).toEqual({ cellWidth: 480, cellHeight: 270 });
    // 1076 / 1920 * 480 = 269, rounded to the even 270.
    expect(spriteGeometry(1920, 1076)).toEqual({ cellWidth: 480, cellHeight: 270 });
    expect(spriteGeometry(1076, 1920)).toEqual({ cellWidth: 270, cellHeight: 480 });
    expect(spriteGeometry(1921, 1081)).toEqual({ cellWidth: 480, cellHeight: 270 });
    // A sliver never becomes zero.
    expect(spriteGeometry(10000, 10)).toEqual({ cellWidth: 480, cellHeight: 2 });
    for (const [width, height] of [[1, 1], [7, 13], [1919, 1079], [1079, 1919], [999, 1001]] as const) {
      const cell = spriteGeometry(width, height);
      expect(cell.cellWidth % 2).toBe(0);
      expect(cell.cellHeight % 2).toBe(0);
      expect(Math.max(cell.cellWidth, cell.cellHeight)).toBe(480);
    }
  });
});

describe("artifactsOf", () => {
  const SLUG = "Sx3_q-Zk0AbCdEfGhIjKlM";
  const variant = (path: string) => ({ width: 1, height: 1, bytes: 1, path });
  const record = (prefix: string) => ({
    variants: {
      avif: [variant(`${prefix}2026/c.w400.abcd1234.avif`), variant(`${prefix}2026/c.w800.abcd1234.avif`)],
      jpeg: variant(`${prefix}2026/c.w2048.abcd1234.jpg`),
    },
  });
  const withVideo = (prefix: string) => ({
    ...record(prefix),
    video: {
      sources: [{ path: `${prefix}2026/c.video.abcd1234.mp4` }],
      sprite: { path: `${prefix}2026/c.sprite.abcd1234.jpg` },
    },
  });

  it("lists a photo's files exactly as the code lists them today", () => {
    for (const prefix of ["", "private/", `u/${SLUG}/`]) {
      expect(artifactsOf(record(prefix)).map((artifact) => artifact.path)).toEqual([
        `${prefix}2026/c.w400.abcd1234.avif`,
        `${prefix}2026/c.w800.abcd1234.avif`,
        `${prefix}2026/c.w2048.abcd1234.jpg`,
      ]);
    }
    expect(artifactsOf(record("")).map((artifact) => artifact.role)).toEqual(["avif", "avif", "jpeg"]);
  });

  it("lists a photo's download after its variants, under the same prefix", () => {
    for (const prefix of ["", "private/", `u/${SLUG}/`]) {
      const files = artifactsOf({ ...record(prefix), download: { path: `${prefix}2026/c.full.abcd1234.jpg` } });
      expect(files.at(-1)).toEqual({
        path: `${prefix}2026/c.full.abcd1234.jpg`,
        root: prefix === "private/" ? "private" : "public",
        role: "download",
      });
      expect(files).toHaveLength(4);
    }
  });

  it("names a download <year>/<id>.full.<hash8>.jpg, and every artifact name matches MEDIA_FILE_TAIL", () => {
    expect(downloadPath("2026", "c", "abcd1234")).toBe("2026/c.full.abcd1234.jpg");
    expect(isDownloadPath("u/x/2026/c.full.abcd1234.jpg")).toBe(true);
    expect(isDownloadPath("2026/c.w400.abcd1234.jpg")).toBe(false);
    expect(isDownloadPath("2026/c.full.abcd123.jpg")).toBe(false);
    const tail = new RegExp(`${MEDIA_FILE_TAIL}$`);
    for (const name of ["c.full.abcd1234.jpg", "c.w400.abcd1234.avif", "c.video.abcd1234.mp4", "c.sprite.abcd1234.jpg"]) {
      expect(tail.test(name), name).toBe(true);
    }
    for (const name of ["c.full.abcd1234.avif", "c.full.abcd1234.mp4", "c.full.abcd123.jpg", "c.fullsize.abcd1234.jpg"]) {
      expect(tail.test(name), name).toBe(false);
    }
  });

  it("adds the rendition and the sprite of a video after the poster files", () => {
    expect(artifactsOf(withVideo(""))).toEqual([
      { path: "2026/c.w400.abcd1234.avif", root: "public", role: "avif" },
      { path: "2026/c.w800.abcd1234.avif", root: "public", role: "avif" },
      { path: "2026/c.w2048.abcd1234.jpg", root: "public", role: "jpeg" },
      { path: "2026/c.video.abcd1234.mp4", root: "public", role: "video" },
      { path: "2026/c.sprite.abcd1234.jpg", root: "public", role: "sprite" },
    ]);
  });

  it("puts private files on the private root only; unlisted ones are public-root files in a secret folder", () => {
    for (const files of [artifactsOf(record("private/")), artifactsOf(withVideo("private/"))]) {
      expect(files.every((artifact) => artifact.root === "private")).toBe(true);
    }
    for (const artifact of artifactsOf(withVideo(`u/${SLUG}/`))) {
      expect(artifact.root).toBe("public");
      expect(artifact.path.startsWith(`u/${SLUG}/`)).toBe(true);
    }
  });

  it("agrees with where mediaDiskPath puts each file", () => {
    for (const prefix of ["", "private/", `u/${SLUG}/`]) {
      for (const { path, root } of artifactsOf(withVideo(prefix))) {
        expect(mediaDiskPath(path).startsWith(root === "private" ? "media-private/" : "media/")).toBe(true);
        expect(mediaRootOf(path)).toBe(root);
      }
    }
  });
});

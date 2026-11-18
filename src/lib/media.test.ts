import { describe, expect, it } from "vitest";
import { planVariants } from "../../pipeline/photo-variants";
import {
  mediaBase,
  mediaUrl,
  spriteUrl,
  thumbnailSize,
  thumbnailUrl,
  timelineVariants,
} from "./media";
import { avifLongEdges, scaleToLongEdge, variantPath } from "./media-spec";
import { thumbhashToHex } from "./build/thumbhash-color";

describe("media URLs", () => {
  it("defaults to /media and trims trailing slashes", () => {
    expect(mediaBase(undefined)).toBe("/media");
    expect(mediaBase("")).toBe("/media");
    expect(mediaBase("https://cdn.example.com/m//")).toBe("https://cdn.example.com/m");
  });

  it("joins base and path", () => {
    expect(mediaUrl("2026/a.w400.abcd1234.avif", "/media")).toBe(
      "/media/2026/a.w400.abcd1234.avif",
    );
    expect(mediaUrl("/2026/a.avif", "https://x.test/m")).toBe(
      "https://x.test/m/2026/a.avif",
    );
    expect(variantPath("2026", "a", 800, "abcd1234")).toBe("2026/a.w800.abcd1234.avif");
  });
});

describe("spriteUrl", () => {
  const item = { id: "clip-1", width: 1920, height: 1080, hash8: "abcd1234", takenAt: "2026-09-10T16:24" };

  it("derives the sprite from id, capture year, hash8 and folder only", () => {
    expect(spriteUrl(item, "/media")).toBe("/media/2026/clip-1.sprite.abcd1234.jpg");
    expect(spriteUrl({ ...item, dir: "private/" }, "https://x.test/m")).toBe(
      "https://x.test/m/private/2026/clip-1.sprite.abcd1234.jpg",
    );
    const slug = "Sx3_q-Zk0AbCdEfGhIjKlM";
    expect(spriteUrl({ ...item, dir: `u/${slug}/` }, "/media")).toBe(
      `/media/u/${slug}/2026/clip-1.sprite.abcd1234.jpg`,
    );
  });

  it("does not depend on the size", () => {
    expect(spriteUrl({ ...item, width: 1080, height: 1920 }, "/media")).toBe(spriteUrl(item, "/media"));
  });
});

describe("variant geometry", () => {
  it("matches the pipeline plan for large, small and odd sources", () => {
    for (const [width, height] of [
      [4096, 2731],
      [2731, 4096],
      [1200, 800],
      [300, 500],
      [6000, 1000],
    ] as const) {
      const planned = planVariants(width, height).avif;
      expect(avifLongEdges(width, height)).toEqual(planned.map((p) => p.longEdge));
      for (const plan of planned) {
        expect(scaleToLongEdge(width, height, plan.longEdge)).toEqual({
          width: plan.width,
          height: plan.height,
        });
      }
    }
  });

  it("limits timeline variants to 400-1600 and reports pixel widths", () => {
    expect(timelineVariants(2731, 4096)).toEqual([
      { longEdge: 400, width: 267 },
      { longEdge: 800, width: 533 },
      { longEdge: 1600, width: 1067 },
    ]);
    expect(timelineVariants(1200, 800).map((v) => v.longEdge)).toEqual([400, 800, 1200]);
  });
});

describe("thumbnails", () => {
  const item = { id: "a", width: 2731, height: 4096, hash8: "abcd1234", takenAt: "2026-09-10T10:00" };

  it("use the smallest variant and its real size", () => {
    expect(thumbnailUrl(item, "/media")).toBe("/media/2026/a.w400.abcd1234.avif");
    expect(thumbnailSize(item)).toEqual({ width: 267, height: 400 });
  });

  it("keep the photo's own size when it is below the standard ones", () => {
    const small = { ...item, width: 300, height: 200 };
    expect(thumbnailUrl(small, "/media")).toBe("/media/2026/a.w300.abcd1234.avif");
    expect(thumbnailSize(small)).toEqual({ width: 300, height: 200 });
  });
});

describe("ThumbHash colour", () => {
  it("returns six hex digits of the average colour", () => {
    expect(thumbhashToHex("3jgKBYIOmXt/m3RdVfRYdkgLqlgG")).toMatch(/^[0-9a-f]{6}$/);
  });
});

import { describe, expect, it } from "vitest";
import { planVariants } from "../../pipeline/variants";
import {
  avifLongEdges,
  mediaBase,
  mediaUrl,
  timelineVariants,
  variantPath,
  variantSize,
} from "./media";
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
        expect(variantSize(width, height, plan.longEdge)).toEqual({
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

describe("ThumbHash colour", () => {
  it("returns six hex digits of the average colour", () => {
    expect(thumbhashToHex("3jgKBYIOmXt/m3RdVfRYdkgLqlgG")).toMatch(/^[0-9a-f]{6}$/);
  });
});

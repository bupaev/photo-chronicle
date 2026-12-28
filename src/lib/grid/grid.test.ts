import { describe, expect, it } from "vitest";
import { DEFAULT_GAP_INDEX, GAP_BASES, gapBase, gridGap, parseGapIndex } from "./gap";
import { resolveAlt, type GridItem } from "./item";
import { renderItem, srcsetFor } from "./markup";
import {
  feedWheel,
  INITIAL_WHEEL,
  pinchGrid,
  pinchRelease,
  stepScale,
} from "./scale-gesture";
import { sizesFor } from "./sizes";
import {
  decodeTuple,
  decodeYear,
  encodeTuple,
  LEGACY_TUPLE_LENGTH,
  TUPLE_FIELDS,
  TUPLE_LENGTH,
} from "./tuples";

const landscape: GridItem = {
  id: "20260910-dsc00454",
  width: 4096,
  height: 2731,
  hash8: "3f9a1c72",
  color: "a1b2c3",
  takenAt: "2026-09-10T16:24",
  alt: "Friends laugh",
};
const portrait: GridItem = {
  ...landscape,
  id: "p1",
  width: 2731,
  height: 4096,
  alt: "",
};

describe("grid markup", () => {
  it("escapes the alt text", () => {
    const html = renderItem(
      { ...landscape, alt: `"><script>alert(1)</script>` },
      { base: "/media" },
    );
    expect(html).not.toContain("<script>");
    expect(html).toContain('alt="&quot;&gt;&lt;script&gt;');
  });

  it("links to the photo page and sets the aspect ratio and colour", () => {
    const html = renderItem(landscape, { base: "/media" });
    expect(html).toContain('href="/photo/20260910-dsc00454/"');
    expect(html).toContain("--ar:1.4998");
    expect(html).toContain("--bg:#a1b2c3");
    expect(html).toContain('width="4096" height="2731"');
  });

  it("uses real pixel widths in srcset for portrait photos", () => {
    expect(srcsetFor(portrait, "/media")).toBe(
      [
        "/media/2026/p1.w400.3f9a1c72.avif 267w",
        "/media/2026/p1.w800.3f9a1c72.avif 533w",
        "/media/2026/p1.w1600.3f9a1c72.avif 1067w",
      ].join(", "),
    );
  });

  it("loads the first items eagerly and the rest lazily", () => {
    expect(renderItem(landscape, { eager: true })).toContain('fetchpriority="high"');
    expect(renderItem(landscape)).toContain('loading="lazy"');
  });

  it("changes sizes with the scale", () => {
    const small = sizesFor("small", 1.5);
    expect(small).toContain("(100vw - 16px) - 16px) / 3");
    expect(small).toContain("- 40px) / 6");
    expect(sizesFor("medium", 1.5)).toContain("- 32px) / 3");
    expect(sizesFor("large", 1.5)).toContain("127.5vh");
    expect(renderItem(landscape, { scale: "large" })).toContain("127.484vh");
  });
});

describe("alt text", () => {
  it("prefers the stored text", () => {
    expect(resolveAlt(landscape)).toBe("Friends laugh");
  });

  it("falls back to a dated sentence", () => {
    expect(resolveAlt(portrait)).toBe("Photo taken on 10 September 2026");
  });
});

describe("tuples", () => {
  it("keeps the wire order: new fields are only ever appended", () => {
    expect([...TUPLE_FIELDS]).toEqual([
      "id",
      "width",
      "height",
      "hash8",
      "color",
      "takenAt",
      "alt",
      "dir",
      "duration",
    ]);
    expect(TUPLE_LENGTH).toBe(9);
    expect(LEGACY_TUPLE_LENGTH).toBe(8);
    expect(encodeTuple(landscape)).toEqual([
      "20260910-dsc00454",
      4096,
      2731,
      "3f9a1c72",
      "a1b2c3",
      "2026-09-10T16:24",
      "Friends laugh",
      "",
      0,
    ]);
    expect(decodeTuple([...encodeTuple(landscape), "extra"])).toBeNull();
  });

  it("round-trips", () => {
    expect(decodeTuple(encodeTuple(landscape))).toEqual(landscape);
    expect(decodeTuple(JSON.parse(JSON.stringify(encodeTuple(portrait))))).toEqual(
      portrait,
    );
  });

  it("carries the media folder of a private or unlisted photo, empty for a public one", () => {
    const slug = "Sx3_q-Zk0AbCdEfGhIjKlM";
    for (const dir of ["private/", `u/${slug}/`]) {
      const item = { ...landscape, dir };
      expect(encodeTuple(item)[7]).toBe(dir);
      expect(decodeTuple(JSON.parse(JSON.stringify(encodeTuple(item))))).toEqual(item);
    }
    expect(encodeTuple(landscape)[7]).toBe("");
    expect(decodeTuple(encodeTuple(landscape))).not.toHaveProperty("dir");
    for (const dir of ["private", "/private/", "../", `u/short/`, "x/", 5, null]) {
      expect(decodeTuple([...encodeTuple(landscape).slice(0, 7), dir, 0])).toBeNull();
      expect(decodeTuple([...encodeTuple(landscape).slice(0, 7), dir])).toBeNull();
    }
  });

  it("carries the duration of a video, 0 for a photo", () => {
    expect(encodeTuple(landscape).at(-1)).toBe(0);
    expect(decodeTuple(encodeTuple(landscape))).not.toHaveProperty("duration");
    const clip = { ...landscape, duration: 13 };
    expect(encodeTuple(clip).at(-1)).toBe(13);
    expect(decodeTuple(JSON.parse(JSON.stringify(encodeTuple(clip))))).toEqual(clip);
    for (const duration of [-1, 1.5, "3", null, Number.NaN]) {
      expect(decodeTuple([...encodeTuple(landscape).slice(0, 8), duration])).toBeNull();
    }
  });

  it("still decodes the tuple of the previous release, without a duration", () => {
    const legacy = encodeTuple(landscape).slice(0, LEGACY_TUPLE_LENGTH);
    expect(legacy).toHaveLength(8);
    expect(decodeTuple(legacy)).toEqual(landscape);
    expect(decodeYear([legacy, encodeTuple({ ...portrait, duration: 4 })])).toEqual([
      landscape,
      { ...portrait, duration: 4 },
    ]);
    expect(decodeTuple([...legacy, 0, "extra"])).toBeNull();
    expect(decodeTuple(legacy.slice(0, 7))).toBeNull();
  });

  it("rejects malformed entries and keeps the valid ones", () => {
    expect(decodeTuple(["a"])).toBeNull();
    expect(decodeTuple(["a", 1, 1, "zz", "a1b2c3", "2026-09-10T16:24", "", "", 0])).toBeNull();
    expect(decodeYear([encodeTuple(landscape), 5])).toEqual([landscape]);
  });

  it("treats a file that is not a list, or decodes to nothing, as an error", () => {
    expect(() => decodeYear("nope")).toThrow();
    expect(() => decodeYear([["a"], 5])).toThrow();
    expect(decodeYear([])).toEqual([]);
  });
});

describe("grid scale gestures", () => {
  it("steps between the stops and stays at the ends", () => {
    expect(stepScale("small", 1)).toBe("medium");
    expect(stepScale("medium", 1)).toBe("large");
    expect(stepScale("large", 1)).toBe("large");
    expect(stepScale("medium", -1)).toBe("small");
    expect(stepScale("small", -1)).toBe("small");
  });

  it("gives one step per wheel gesture", () => {
    let state = INITIAL_WHEEL;
    const steps: number[] = [];
    // A trackpad pinch: many small deltas in quick succession.
    for (let index = 0; index < 20; index++) {
      const result = feedWheel(state, -8, 1000 + index * 16);
      state = result.state;
      steps.push(result.step);
    }
    expect(steps.filter((step) => step !== 0)).toEqual([1]);
  });

  it("starts a new gesture after a pause, and in the other direction", () => {
    let result = feedWheel(INITIAL_WHEEL, -100, 0);
    expect(result.step).toBe(1);
    result = feedWheel(result.state, -100, 50);
    expect(result.step).toBe(0);
    result = feedWheel(result.state, 100, 1000);
    expect(result.step).toBe(-1);
  });

  it("ignores tiny movements", () => {
    expect(feedWheel(INITIAL_WHEEL, -10, 0).step).toBe(0);
  });

  it("zooms with the fingers and changes the size half way to the next one", () => {
    expect(pinchGrid("medium", "medium", 1.3, "mobile")).toEqual({ scale: "medium", zoom: 1.3 });
    // Two photos in a row become one: twice as wide, so the zoom halves.
    expect(pinchGrid("medium", "medium", 1.6, "mobile")).toEqual({ scale: "large", zoom: 0.8 });
    expect(pinchGrid("medium", "medium", 0.6, "mobile").scale).toBe("small");
  });

  it("goes through all three sizes in one pinch, and back", () => {
    const large = pinchGrid("small", "small", 3, "mobile");
    expect(large.scale).toBe("large");
    expect(large.zoom).toBeCloseTo(1);
    const small = pinchGrid("small", "large", 1, "mobile");
    expect(small.scale).toBe("small");
    expect(small.zoom).toBeCloseTo(1);
  });

  it("does not flicker between two sizes at the middle", () => {
    const middle = Math.SQRT2;
    expect(pinchGrid("medium", "medium", middle, "mobile").scale).toBe("medium");
    expect(pinchGrid("medium", "large", middle, "mobile").scale).toBe("large");
  });

  it("gives way only a little past the ends", () => {
    const larger = pinchGrid("large", "large", 3, "mobile");
    expect(larger.scale).toBe("large");
    expect(larger.zoom).toBeGreaterThan(1);
    expect(larger.zoom).toBeLessThan(1.5);
    const smaller = pinchGrid("small", "small", 0.3, "mobile");
    expect(smaller.scale).toBe("small");
    expect(smaller.zoom).toBeGreaterThan(0.6);
    expect(smaller.zoom).toBeLessThan(1);
  });

  it("finishes a short pinch when the fingers leave", () => {
    const release = (scale: "small" | "medium" | "large", zoom: number) =>
      pinchRelease("medium", { scale, zoom }, "mobile").scale;
    expect(release("medium", 1.1)).toBe("medium");
    expect(release("medium", 1.25)).toBe("large");
    expect(release("medium", 0.8)).toBe("small");
    // It has changed the size already: that one stays.
    expect(release("large", 0.75)).toBe("large");
    expect(pinchRelease("large", { scale: "large", zoom: 1.3 }, "mobile").scale).toBe("large");
  });
});

describe("grid gap", () => {
  it("has five positions and the default reproduces 8 / 16 / 24 px", () => {
    expect(GAP_BASES).toEqual([0, 2, 4, 8, 12]);
    expect(gapBase(DEFAULT_GAP_INDEX)).toBe(8);
    expect(gridGap(3, "small", "wide")).toBe(8);
    expect(gridGap(3, "medium", "wide")).toBe(16);
    expect(gridGap(3, "large", "wide")).toBe(24);
    expect(gridGap(3, "medium", "compact")).toBe(16);
  });

  it("multiplies the base by 1, 2 and 3 for every position on tablet and desktop", () => {
    for (const [index, base] of GAP_BASES.entries()) {
      expect(gridGap(index, "small", "wide")).toBe(base);
      expect(gridGap(index, "medium", "wide")).toBe(base * 2);
      expect(gridGap(index, "large", "compact")).toBe(base * 3);
    }
  });

  it("uses the base capped at 8 px for small and medium on a phone, twice it for large", () => {
    expect(gridGap(4, "small", "mobile")).toBe(8);
    expect(gridGap(4, "medium", "mobile")).toBe(8);
    expect(gridGap(2, "medium", "mobile")).toBe(4);
    expect(gridGap(0, "large", "mobile")).toBe(0);
    expect(gridGap(3, "large", "mobile")).toBe(16);
    expect(gridGap(4, "large", "mobile")).toBe(24);
  });

  it("falls back to the default for anything that is not a position", () => {
    expect(parseGapIndex("4")).toBe(4);
    expect(parseGapIndex(0)).toBe(0);
    expect(parseGapIndex("5")).toBe(DEFAULT_GAP_INDEX);
    expect(parseGapIndex("x")).toBe(DEFAULT_GAP_INDEX);
    expect(parseGapIndex(null)).toBe(DEFAULT_GAP_INDEX);
    expect(parseGapIndex(1.5)).toBe(DEFAULT_GAP_INDEX);
  });

  it("follows the width of the rail", () => {
    // Desktop: 168 px wide rail + 2 x 24 px padding, or 56 + 48 when compact.
    expect(sizesFor("medium", 1.5)).toContain("min(100vw - 216px, 1352px)");
    expect(sizesFor("medium", 1.5, 3, "compact")).toContain("min(100vw - 104px, 1352px)");
    // Tablet: 80 px wide rail, or 56.
    expect(sizesFor("small", 1.5, 3, "full")).toContain("(100vw - 128px)");
    expect(sizesFor("small", 1.5, 3, "compact")).toContain("(100vw - 104px)");
    // The phone has no rail.
    expect(sizesFor("small", 1.5, 3, "compact")).toContain("(max-width: 768px) min((100vw - 16px)");
    expect(renderItem(landscape, { scale: "large", rail: "compact" })).toContain(
      "min(100vw - 104px, 1352px)",
    );
  });

  it("is what sizes are computed from", () => {
    expect(sizesFor("medium", 1.5, 4)).toContain("- 48px) / 3");
    expect(sizesFor("small", 1.5, 0)).toContain("(100vw - 128px) - 0px) / 4");
    expect(sizesFor("small", 1.5)).toBe(sizesFor("small", 1.5, DEFAULT_GAP_INDEX));
    expect(renderItem(landscape, { scale: "medium", gap: 4 })).toContain("- 48px) / 3");
  });
});


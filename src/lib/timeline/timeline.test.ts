import { describe, expect, it } from "vitest";
import { formatDate, formatMonth, monthKey } from "@/lib/dates";
import { groupByMonth } from "./grouping";
import { resolveAlt, type TimelineItem } from "@/lib/grid/item";
import { buildManifest, parseManifest } from "./manifest";
import { escapeHtml, renderItem, renderMonth, srcsetFor } from "@/lib/grid/markup";
import { DEFAULT_GAP_INDEX, GAP_BASES, gapBase, gridGap, parseGapIndex } from "@/lib/grid/gap";
import { timelineAtHref, yearFromPhotoId, yearsToFetch } from "./locate";
import { sizesFor } from "@/lib/grid/sizes";
import {
  feedWheel,
  INITIAL_WHEEL,
  pinchStep,
  scaleForKey,
  stepScale,
} from "@/lib/grid/scale-gesture";
import { decodeTuple, decodeYear, encodeTuple } from "@/lib/grid/tuples";

const landscape: TimelineItem = {
  id: "20260910-dsc00454",
  width: 4096,
  height: 2731,
  hash8: "3f9a1c72",
  color: "a1b2c3",
  takenAt: "2026-09-10T16:24",
  alt: "Friends laugh",
};
const portrait: TimelineItem = {
  ...landscape,
  id: "p1",
  width: 2731,
  height: 4096,
  alt: "",
};

describe("month grouping", () => {
  it("groups consecutive items and keeps order", () => {
    const items = [
      { takenAt: "2026-09-10T10:00", n: 1 },
      { takenAt: "2026-09-01T10:00", n: 2 },
      { takenAt: "2026-08-31T23:59", n: 3 },
      { takenAt: "2026-05-02T08:00", n: 4 },
    ];
    expect(groupByMonth(items).map((g) => [g.key, g.items.map((i) => i.n)])).toEqual([
      ["2026-09", [1, 2]],
      ["2026-08", [3]],
      ["2026-05", [4]],
    ]);
  });

  it("returns nothing for no items", () => {
    expect(groupByMonth([])).toEqual([]);
  });

  it("formats month and date without shifting the day", () => {
    expect(monthKey("2026-09-10T16:24")).toBe("2026-09");
    expect(formatMonth("2026-09")).toBe("September 2026");
    expect(formatDate("2026-09-01T00:00")).toBe("1 September 2026");
  });

  it("counts photos per year for the manifest", () => {
    expect(
      buildManifest([
        { takenAt: "2026-01-01T00:00" },
        { takenAt: "2026-01-02T00:00" },
        { takenAt: "2025-12-31T00:00" },
      ]),
    ).toEqual([
      { year: "2026", count: 2 },
      { year: "2025", count: 1 },
    ]);
    expect(parseManifest([{ year: "2026", count: 3 }, { year: "x" }, null])).toEqual([
      { year: "2026", count: 3 },
    ]);
  });
});

describe("timeline markup", () => {
  it("escapes text", () => {
    expect(escapeHtml(`<a href="x">Tom & 'Jerry'</a>`)).toBe(
      "&lt;a href=&quot;x&quot;&gt;Tom &amp; &#39;Jerry&#39;&lt;/a&gt;",
    );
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

  it("wraps items in a month section with a heading", () => {
    const html = renderMonth("2026-09", "<i></i>");
    expect(html).toContain('data-month="2026-09"');
    expect(html).toContain(">September 2026</h2>");
    expect(html).toContain('<div class="tl-grid"><i></i></div>');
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
  it("round-trips", () => {
    expect(decodeTuple(encodeTuple(landscape))).toEqual(landscape);
    expect(decodeTuple(JSON.parse(JSON.stringify(encodeTuple(portrait))))).toEqual(
      portrait,
    );
  });

  it("rejects malformed entries and keeps the valid ones", () => {
    expect(decodeTuple(["a"])).toBeNull();
    expect(decodeTuple(["a", 1, 1, "zz", "a1b2c3", "2026-09-10T16:24", ""])).toBeNull();
    expect(decodeYear([encodeTuple(landscape), 5])).toEqual([landscape]);
    expect(decodeYear("nope")).toEqual([]);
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

  it("steps for a pinch that spreads or closes enough", () => {
    expect(pinchStep(100, 120)).toBe(0);
    expect(pinchStep(100, 140)).toBe(1);
    expect(pinchStep(100, 70)).toBe(-1);
    expect(pinchStep(0, 70)).toBe(0);
  });

  it("maps the number keys to the scales", () => {
    expect(scaleForKey("1")).toBe("small");
    expect(scaleForKey("2")).toBe("medium");
    expect(scaleForKey("3")).toBe("large");
    expect(scaleForKey("4")).toBeNull();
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

describe("locating a photo for a deep link", () => {
  it("reads the year from the date a file name starts with", () => {
    expect(yearFromPhotoId("20260910-dsc00454")).toBe("2026");
    expect(yearFromPhotoId("20231231-img")).toBe("2023");
    expect(yearFromPhotoId("dsc00454")).toBeNull();
    expect(yearFromPhotoId("20261317-dsc")).toBeNull();
    expect(yearFromPhotoId("123456789")).toBeNull();
    expect(yearFromPhotoId("18500101-old")).toBeNull();
  });

  it("fetches the years from the newest up to the photo's", () => {
    const years = ["2026", "2025", "2024", "2023"];
    expect(yearsToFetch(years, "20260910-a")).toEqual(["2026"]);
    expect(yearsToFetch(years, "20240101-a")).toEqual(["2026", "2025", "2024"]);
  });

  it("looks everywhere for an id without a date and nowhere for a year the site lacks", () => {
    const years = ["2026", "2025"];
    expect(yearsToFetch(years, "dsc0001")).toEqual(["2026", "2025"]);
    expect(yearsToFetch(years, "20100101-a")).toEqual([]);
    expect(yearsToFetch([], "20260101-a")).toEqual([]);
  });

  it("links to the timeline with the id escaped", () => {
    expect(timelineAtHref("20260910-dsc00454")).toBe("/?at=20260910-dsc00454");
    expect(timelineAtHref("a b&c")).toBe("/?at=a%20b%26c");
  });
});

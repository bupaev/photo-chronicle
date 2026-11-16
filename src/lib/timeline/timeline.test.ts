import { describe, expect, it } from "vitest";
import { formatDate, formatMonth, monthKey } from "./dates";
import { groupByMonth } from "./grouping";
import { resolveAlt, type TimelineItem } from "./item";
import { buildManifest, parseManifest } from "./manifest";
import { escapeHtml, renderItem, renderMonth, srcsetFor } from "./markup";
import { sizesFor } from "./sizes";
import { decodeTuple, decodeYear, encodeTuple } from "./tuples";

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
    expect(formatDate("2026-09-01T00:00")).toBe("September 1, 2026");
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
    expect(small).toContain("(100vw - 16px) - 8px) / 3");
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
    expect(resolveAlt(portrait)).toBe("Photo taken on September 10, 2026");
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

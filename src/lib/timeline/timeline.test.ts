import { describe, expect, it } from "vitest";
import { groupByMonth } from "./grouping";
import { timelineAtHref } from "./locate";
import { buildManifest, parseManifest } from "./manifest";
import { renderMonth } from "./markup";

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

describe("month markup", () => {
  it("wraps items in a month section with a heading", () => {
    const html = renderMonth("2026-09", "<i></i>");
    expect(html).toContain('data-month="2026-09"');
    expect(html).toContain(">September 2026</h2>");
    expect(html).toContain('<div class="tl-grid"><i></i></div>');
  });
});

describe("deep link to the timeline", () => {
  it("links to the timeline with the id escaped", () => {
    expect(timelineAtHref("20260910-dsc00454")).toBe("/?at=20260910-dsc00454");
    expect(timelineAtHref("a b&c")).toBe("/?at=a%20b%26c");
  });
});

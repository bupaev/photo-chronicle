import { describe, expect, it } from "vitest";
import { groupByMonth } from "./grouping";
import { timelineAtHref, yearFromPhotoId, yearsToFetch } from "./locate";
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

import { describe, expect, it } from "vitest";
import { contextView, contextViewScript } from "./context-view";
import type { GridItem } from "@/lib/grid/item";

const items: GridItem[] = Array.from({ length: 12 }, (_, index) => ({
  id: `p${index}`,
  width: 3000,
  height: 2000,
  color: "112233",
  hash8: "abcdef12",
  takenAt: "2026-01-01T00:00:00",
  alt: `Photo ${index}`,
}));
const album = { kind: "album", id: "club" } as const;
const sequence = { title: "Club", items };

describe("contextView", () => {
  it("has the label, the links and the filmstrip of the photo's place", () => {
    const view = contextView(album, sequence, "p4")?.view;
    expect(view?.label).toBe("Club · 5 / 12");
    expect(view?.back.href).toBe("/album/club/");
    expect(view?.previous?.href).toBe("/photo/p3/?in=album:club");
    expect(view?.next?.href).toBe("/photo/p5/?in=album:club");
    expect(view?.strip.html).toContain('aria-current="page"');
  });

  it("names the thumbnails of the filmstrip page a step turns to", () => {
    const thumbs = contextView(album, sequence, "p4")?.thumbs ?? [];
    expect(thumbs.some((url) => url.includes("p9."))).toBe(true);
    expect(new Set(thumbs).size).toBe(thumbs.length);
  });

  it("is null for a photo outside the context", () => {
    expect(contextView(album, sequence, "other")).toBeNull();
  });
});

describe("contextViewScript", () => {
  const view = contextView(album, sequence, "p4")?.view;

  function run(stored: string | null, path = "/photo/p4/"): string[] {
    const touched: string[] = [];
    const element = {
      setAttribute: (name: string) => touched.push(name),
      removeAttribute: (name: string) => touched.push(`-${name}`),
    };
    new Function("document", "sessionStorage", "location", contextViewScript())(
      { querySelector: () => element, documentElement: element },
      { getItem: () => stored },
      { pathname: path, search: "?in=album:club" },
    );
    return touched;
  }
  const left = JSON.stringify({ url: "/photo/p4/?in=album:club", view });

  it("shows the view left for this page and lifts the pending state", () => {
    expect(run(left)).toContain("-data-context-pending");
  });

  it("leaves the page alone without one, with a broken one, or with another page's", () => {
    expect(run(null)).toEqual([]);
    expect(run("{")).toEqual([]);
    expect(run(left, "/photo/p5/")).toEqual([]);
  });
});

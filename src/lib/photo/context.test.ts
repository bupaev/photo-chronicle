import { describe, expect, it } from "vitest";
import { storyPhotoOrder } from "@/lib/collection/story-order";
import type { StoryBlock } from "@/lib/schema";
import {
  backHref,
  backLabel,
  contextDataUrl,
  contextLabel,
  contextQuery,
  parseContext,
  referrerIsTarget,
  searchContext,
  sequenceView,
} from "./context";
import { decodeContextFile, toContextFile } from "./context-data";
import { extendTrail, parseTrail, stepsBack } from "./trail";
import {
  photoPageSrcset,
  renderStripItems,
  renderStripLists,
  stripMetrics,
  stripStyle,
  stripThumbnail,
} from "./strip";
import { photoHref } from "@/lib/photo/href";

const item = (id: string, width = 6000, height = 4000) => ({
  id,
  width,
  height,
  hash8: "0123abcd",
  color: "aabbcc",
  takenAt: "2026-05-09T19:00",
  alt: `Alt ${id}`,
});

describe("context in the URL", () => {
  it("round-trips album, story and search", () => {
    for (const context of [
      { kind: "album", id: "old-port-2026-05-09" },
      { kind: "story", id: "rain-in-lisbon-2026-09-10" },
      { kind: "search", query: "q=bar&tags=evening&year=2026" },
      { kind: "search", query: "q=caf%C3%A9" },
      { kind: "search", query: "" },
    ] as const) {
      expect(parseContext(contextQuery(context))).toEqual(context);
    }
  });

  it("writes the documented shape", () => {
    expect(contextQuery({ kind: "album", id: "a-1" })).toBe("?in=album:a-1");
    expect(contextQuery({ kind: "search", query: "q=a b&year=2026" })).toBe(
      "?in=search:q%3Da%20b%26year%3D2026",
    );
    expect(contextQuery({ kind: "timeline" })).toBe("");
  });

  it("treats missing or malformed values as the timeline", () => {
    expect(parseContext("")).toEqual({ kind: "timeline" });
    expect(parseContext("?x=1")).toEqual({ kind: "timeline" });
    expect(parseContext("?in=album")).toEqual({ kind: "timeline" });
    expect(parseContext("?in=album:")).toEqual({ kind: "timeline" });
    expect(parseContext("?in=trip:abc")).toEqual({ kind: "timeline" });
    expect(parseContext("?in=%E0%A4%A")).toEqual({ kind: "timeline" });
  });

  it("finds the parameter among others and accepts an encoded colon", () => {
    expect(parseContext("?x=1&in=album%3Aa-1&y=2")).toEqual({ kind: "album", id: "a-1" });
  });

  it("normalises the query of a results page", () => {
    expect(searchContext("?tags=B,a&q=bar&utm=1")).toEqual({
      kind: "search",
      query: "q=bar&tags=b,a",
    });
    expect(searchContext("")).toEqual({ kind: "search", query: "" });
  });

  it("carries the context in photo links", () => {
    expect(photoHref("p-1", contextQuery({ kind: "story", id: "s" }))).toBe(
      "/photo/p-1/?in=story:s",
    );
    expect(photoHref("p-1")).toBe("/photo/p-1/");
  });
});

describe("back and labels", () => {
  it("points Back at the page the photo was opened from", () => {
    expect(backHref({ kind: "timeline" })).toBe("/");
    expect(backHref({ kind: "album", id: "a-1" })).toBe("/album/a-1/");
    expect(backHref({ kind: "story", id: "s-1" })).toBe("/story/s-1/");
    expect(backHref({ kind: "search", query: "q=bar&year=2026" })).toBe(
      "/search/?q=bar&year=2026",
    );
    expect(backHref({ kind: "search", query: "" })).toBe("/search/");
  });

  it("names Back and shows the position", () => {
    expect(backLabel({ kind: "album", id: "a" }, "Old Port")).toBe(
      "Back to album Old Port",
    );
    expect(backLabel({ kind: "story", id: "s" }, "Grey")).toBe("Back to story Grey");
    expect(backLabel({ kind: "search", query: "" }, undefined)).toBe(
      "Back to search results",
    );
    expect(backLabel({ kind: "timeline" }, undefined)).toBe("Back to the timeline");
    expect(contextLabel({ kind: "album", id: "a" }, "Old Port", 12, 56)).toBe(
      "Old Port · 12 / 56",
    );
    expect(contextLabel({ kind: "search", query: "q=x" }, undefined, 1, 3)).toBe(
      "Search results · 1 / 3",
    );
    expect(contextLabel({ kind: "timeline" }, undefined, 1, 3)).toBe("");
  });

  it("goes through history only when the referrer is the target", () => {
    const origin = "https://photos.paulbu.com";
    expect(referrerIsTarget(`${origin}/`, "/", origin)).toBe(true);
    expect(referrerIsTarget(`${origin}/albums/`, "/", origin)).toBe(false);
    expect(referrerIsTarget(`${origin}/album/a/`, `${origin}/album/a/`, origin)).toBe(
      true,
    );
    expect(referrerIsTarget("https://evil.example/", "/", origin)).toBe(false);
    expect(referrerIsTarget("", "/", origin)).toBe(false);
    expect(
      referrerIsTarget(`${origin}/search/?tags=a,b&q=x`, "/search/?q=x&tags=a,b", origin),
    ).toBe(true);
    expect(referrerIsTarget(`${origin}/search/?q=y`, "/search/?q=x", origin)).toBe(false);
  });

  it("names the static data of albums and stories only", () => {
    expect(contextDataUrl({ kind: "album", id: "a-1" })).toBe(
      "/data/context/album/a-1.json",
    );
    expect(contextDataUrl({ kind: "story", id: "s-1" })).toBe(
      "/data/context/story/s-1.json",
    );
    expect(contextDataUrl({ kind: "search", query: "" })).toBeNull();
    expect(contextDataUrl({ kind: "timeline" })).toBeNull();
  });
});

describe("sequence", () => {
  const items = ["a", "b", "c", "d", "e"].map((id) => item(id));

  it("gives neighbours and position", () => {
    const view = sequenceView(items, "c");
    expect(view?.previous?.id).toBe("b");
    expect(view?.next?.id).toBe("d");
    expect([view?.index, view?.position, view?.total]).toEqual([2, 3, 5]);
  });

  it("wraps around beyond the ends", () => {
    expect(sequenceView(items, "a")?.previous?.id).toBe("e");
    expect(sequenceView(items, "e")?.next?.id).toBe("a");
    expect(sequenceView([item("a")], "a")?.next).toBeUndefined();
  });

  it("is null when the photo is not part of it", () => {
    expect(sequenceView(items, "zzz")).toBeNull();
    expect(sequenceView([], "a")).toBeNull();
  });
});

describe("story order", () => {
  const layout = (...ids: string[]): StoryBlock => ({
    kind: "layout",
    rows: [
      {
        cells: ids.map((photoId) => ({
          kind: "photo" as const,
          photoId,
          widthPercent: 50,
        })),
      },
    ],
  });

  it("follows the text and lists every photo once", () => {
    const blocks: StoryBlock[] = [
      { kind: "prose", html: "<p>x</p>" },
      layout("c", "a"),
      layout("b", "a"),
    ];
    expect(storyPhotoOrder(blocks)).toEqual(["c", "a", "b"]);
    expect(storyPhotoOrder([])).toEqual([]);
  });
});

describe("context file", () => {
  it("round-trips and rejects garbage", () => {
    const file = toContextFile("Old Port", [item("a"), item("b", 4000, 6000)]);
    const decoded = decodeContextFile(JSON.parse(JSON.stringify(file)));
    expect(decoded?.title).toBe("Old Port");
    expect(decoded?.items.map((entry) => entry.id)).toEqual(["a", "b"]);
    expect(decodeContextFile(null)).toBeNull();
    expect(decodeContextFile({ title: 1, photos: [] })).toBeNull();
    expect(decodeContextFile({ title: "x", photos: "no" })).toBeNull();
    expect(() => decodeContextFile({ title: "x", photos: [["bad"]] })).toThrow();
  });
});

describe("filmstrip and warming from compact items", () => {
  it("uses the smallest timeline variant as the thumbnail", () => {
    expect(stripThumbnail(item("a"), "/media")).toEqual({
      url: "/media/2026/a.w400.0123abcd.avif",
      width: 400,
      height: 267,
    });
    expect(stripThumbnail(item("p", 4000, 6000), "/media").width).toBe(267);
  });

  it("lists the page variants up to 2560 px with real widths", () => {
    expect(photoPageSrcset(item("a"), "/media")).toBe(
      [400, 800, 1600, 2560]
        .map((edge, index) => {
          const width = [400, 800, 1600, 2560][index];
          return `/media/2026/a.w${edge}.0123abcd.avif ${width}w`;
        })
        .join(", "),
    );
    // A small source has only its own size.
    expect(photoPageSrcset(item("s", 300, 200), "/media")).toBe(
      "/media/2026/s.w300.0123abcd.avif 300w",
    );
  });

  it("renders links with the context and a plain current thumbnail", () => {
    const html = renderStripItems(
      [
        { item: item("a"), current: false },
        { item: item("b"), current: true },
      ],
      "?in=album:x",
      "/media",
    );
    expect(html).toContain('href="/photo/a/?in=album:x"');
    expect(html).toContain('<span class="thumb current" aria-current="page">');
    expect(html).not.toContain('href="/photo/b/');
  });

  it("sums aspect ratios for the row fit", () => {
    const metrics = stripMetrics(
      [0, 1, 2, 3, 4, 5, 6].map((slot) => ({
        item: item("x", 3000, 2000),
        current: slot === 3,
      })),
    );
    expect(metrics.sum).toBeCloseTo(10.5);
    expect(metrics.gaps).toBe(6);
  });

  it("writes both lists of the filmstrip, one per capacity", () => {
    const entries = (n: number) =>
      Array.from({ length: n }, (_, slot) => ({
        item: item(`p${slot}`),
        current: slot === 0,
      }));
    const html = renderStripLists(
      { desktop: entries(3), mobile: entries(2) },
      "",
      "/media",
    );
    expect(html.match(/<ul data-strip="(desktop|mobile)">/g)).toHaveLength(2);
    expect(html.match(/<li>/g)).toHaveLength(5);
    expect(stripStyle({ desktop: entries(3), mobile: entries(2) })).toContain(
      "--gaps:2;",
    );
  });
});

describe("photo trail", () => {
  const origin = "https://photos.paulbu.com";
  const here = (id: string) => `${origin}/photo/${id}/`;

  it("starts at 1 when the photo is opened from a list", () => {
    expect(extendTrail(`${origin}/album/a/`, here("p1"), null, origin)).toEqual({
      url: here("p1"),
      depth: 1,
      origin: `${origin}/album/a/`,
    });
  });

  it("grows with every step from a photo page of the trail", () => {
    const first = extendTrail(`${origin}/`, here("p1"), null, origin);
    const second = extendTrail(here("p1"), here("p2"), first, origin);
    expect(second).toEqual({ url: here("p2"), depth: 2, origin: `${origin}/` });
    expect(extendTrail(here("p2"), here("p3"), second, origin)?.depth).toBe(3);
  });

  it("has no trail without a usable referrer", () => {
    expect(extendTrail("", here("p1"), null, origin)).toBeNull();
    expect(
      extendTrail("https://elsewhere.example/", here("p1"), null, origin),
    ).toBeNull();
    // A photo page that is not the last one of the trail (a new tab, say).
    expect(extendTrail(here("p9"), here("p1"), null, origin)).toBeNull();
    const last = { url: here("p2"), depth: 2, origin: `${origin}/` };
    expect(extendTrail(here("p9"), here("p1"), last, origin)).toBeNull();
  });

  it("goes back through the whole trail only to the page it started on", () => {
    const trail = { url: here("p3"), depth: 3, origin: `${origin}/album/a/` };
    expect(stepsBack(trail, "/album/a/", origin)).toBe(3);
    expect(stepsBack(trail, "/", origin)).toBe(0);
    expect(stepsBack(null, "/", origin)).toBe(0);
  });

  it("reads a stored trail strictly", () => {
    expect(parseTrail({ url: "u", depth: 2, origin: "o" })).toEqual({
      url: "u",
      depth: 2,
      origin: "o",
    });
    expect(parseTrail({ url: "u", depth: 0, origin: "o" })).toBeNull();
    expect(parseTrail({ url: 1, depth: 1, origin: "o" })).toBeNull();
    expect(parseTrail(null)).toBeNull();
  });
});

import { describe, expect, it } from "vitest";
import {
  blockCaption,
  blockCaptionParts,
  cardSizes,
  collectionHref,
  formatHeading,
  plainText,
  storyPhotoSizes,
  truncate,
} from "./format";
import { collectionOf } from "./membership";

describe("formatHeading", () => {
  it("joins title, place and date and skips a missing place", () => {
    expect(
      formatHeading({ title: "Aktau", place: "Kazakhstan", date: "2023-04-09" }),
    ).toBe("Aktau / Kazakhstan / 2023-04-09");
    expect(formatHeading({ title: "Aktau", date: "2023-04-09" })).toBe(
      "Aktau / 2023-04-09",
    );
  });
});

describe("collectionOf", () => {
  const albums = new Map([["a-1", "Album one"]]);
  const stories = new Map([["s-1", "Story one"]]);

  it("finds the album or the story of a photo and nothing for loose photos", () => {
    expect(collectionOf({ albumId: "a-1" }, albums, stories)).toEqual({
      kind: "album",
      title: "Album one",
      href: "/album/a-1/",
    });
    expect(collectionOf({ albumId: null, storyId: "s-1" }, albums, stories)?.href).toBe(
      "/story/s-1/",
    );
    expect(collectionOf({ albumId: null }, albums, stories)).toBeUndefined();
  });
});

describe("collectionHref", () => {
  it("builds album and story urls", () => {
    expect(collectionHref("album", "old-port-2026-05-09")).toBe(
      "/album/old-port-2026-05-09/",
    );
    expect(collectionHref("story", "a-b")).toBe("/story/a-b/");
  });
});

describe("blockCaption", () => {
  it("shows time and coordinates, omitting what is missing", () => {
    expect(
      blockCaption({
        takenAt: "2026-09-10T14:31:53",
        gps: { lat: 52.5208, lon: 13.4094 },
      }),
    ).toBe("14:31 / 52.5208° N, 13.4094° E");
    expect(blockCaption({ takenAt: "2026-09-10T08:05:00" })).toBe("08:05");
  });

  it("gives the time and the coordinates apart", () => {
    expect(
      blockCaptionParts({
        takenAt: "2026-09-10T14:31:53",
        gps: { lat: 52.5208, lon: 13.4094 },
      }),
    ).toEqual({ time: "14:31", coordinates: "52.5208° N, 13.4094° E" });
    expect(blockCaptionParts({ takenAt: "2026-09-10T08:05:00" }).coordinates).toBe("");
  });
});

describe("plainText and truncate", () => {
  it("strips tags and decodes the entities the renderer writes", () => {
    expect(plainText("<p>A <strong>b</strong> &amp; c</p>\n<p>d</p>")).toBe("A b & c d");
  });

  it("cuts at a word boundary", () => {
    expect(truncate("one two three", 100)).toBe("one two three");
    expect(truncate("one two three", 9)).toBe("one two…");
  });
});

describe("sizes", () => {
  it("describes cards and story photos", () => {
    expect(cardSizes()).toContain("/ 3");
    expect(storyPhotoSizes(30)).toBe(
      "(max-width: 768px) 100vw, calc(min(100vw - 216px, 1360px) * 0.3)",
    );
  });
});

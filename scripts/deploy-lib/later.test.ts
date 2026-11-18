import { describe, expect, it } from "vitest";
import type { Manifest } from "../publish-lib/plan.ts";
import { dueLater, emptyLater, mergeLater, parseLater, withoutPaths } from "./later.ts";

const tree = (...paths: string[]): Manifest => ({ version: 1, recordedAt: "x", files: Object.fromEntries(paths.map((path) => [path, "1"])) });
const day = (n: number) => new Date(Date.UTC(2026, 10, n));

describe("the deploy-later list", () => {
  it("records waiting assets with the day they were first seen and keeps the older date", () => {
    const first = mergeLater(emptyLater(), ["_astro/a.js", "media/2026/x.w1.aaaaaaaa.avif"], tree(), day(1));
    const second = mergeLater(first, ["_astro/a.js", "_astro/b.js"], tree(), day(5));
    expect(second.entries).toEqual({
      "_astro/a.js": day(1).toISOString(),
      "media/2026/x.w1.aaaaaaaa.avif": day(1).toISOString(),
      "_astro/b.js": day(5).toISOString(),
    });
  });

  it("waits for private media too, only for single media files", () => {
    const state = mergeLater(emptyLater(), ["media-private/2026/a.w1.aaaaaaaa.avif", "media-private/2026", "media-private/x/y/a.w1.aaaaaaaa.avif"], tree(), day(1));
    expect(Object.keys(state.entries)).toEqual(["media-private/2026/a.w1.aaaaaaaa.avif"]);
    expect(dueLater(state, tree(), day(9))).toEqual(["media-private/2026/a.w1.aaaaaaaa.avif"]);
    expect(dueLater(state, tree("media-private/2026/a.w1.aaaaaaaa.avif"), day(9))).toEqual([]);
  });

  it("never records a path that is not an immutable asset", () => {
    expect(mergeLater(emptyLater(), ["photo/x/index.html", "data/search.json", "../media/x"], tree(), day(1)).entries).toEqual({});
  });

  it("drops a path that is in the tree again", () => {
    const state = mergeLater(emptyLater(), ["_astro/a.js"], tree(), day(1));
    expect(mergeLater(state, [], tree("_astro/a.js"), day(2)).entries).toEqual({});
  });

  it("is due after seven days, and only while it is still unused", () => {
    const state = mergeLater(emptyLater(), ["_astro/a.js"], tree(), day(1));
    expect(dueLater(state, tree(), day(7))).toEqual([]);
    expect(dueLater(state, tree(), day(8))).toEqual(["_astro/a.js"]);
    expect(dueLater(state, tree("_astro/a.js"), day(20))).toEqual([]);
  });

  it("forgets what was removed", () => {
    const state = mergeLater(emptyLater(), ["_astro/a.js", "_astro/b.js"], tree(), day(1));
    expect(Object.keys(withoutPaths(state, ["_astro/a.js"]).entries)).toEqual(["_astro/b.js"]);
  });

  it("round-trips and refuses a file with a path outside the assets", () => {
    const state = mergeLater(emptyLater(), ["_astro/a.js"], tree(), day(1));
    expect(parseLater(JSON.stringify(state))).toEqual(state);
    expect(() => parseLater(JSON.stringify({ version: 1, entries: { "photo/a/index.html": day(1).toISOString() } }))).toThrow("waiting asset");
    expect(() => parseLater("{}")).toThrow("deploy-later");
  });
});

import { existsSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { dataPaths } from "../src/lib/data-paths";

/** The browser's data URLs and the pages that write the files must name the same routes. */

const PAGES = join(import.meta.dirname, "../src/pages");

/** The page behind each URL, with its route parameters as Astro spells them. */
const routes: Record<keyof typeof dataPaths, readonly string[]> = {
  search: [dataPaths.search],
  map: [dataPaths.map],
  palette: [dataPaths.palette],
  timeline: [dataPaths.timeline("[year]")],
  context: (["album", "story", "tag"] as const).map((kind) => dataPaths.context(kind, "[id]")),
  download: (["album", "story"] as const).map((kind) => dataPaths.download(kind, "[id]")),
  unlistedDownload: [dataPaths.unlistedDownload("[slug]")],
};
const files = Object.values(routes)
  .flat()
  .map((url) => `${decodeURIComponent(url).slice(1)}.ts`);

describe("the data paths", () => {
  it.each(files)("%s is a page", (file) => {
    expect(existsSync(join(PAGES, file))).toBe(true);
  });

  it("cover every page under /data/", () => {
    const pages = readdirSync(join(PAGES, "data"), {
      recursive: true,
      withFileTypes: true,
    })
      .filter((entry) => entry.isFile())
      .map((entry) => relative(PAGES, join(entry.parentPath, entry.name)));
    expect(files.toSorted()).toEqual(pages.toSorted());
  });
});

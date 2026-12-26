/**
 * The URLs of the site's own JSON files, which `src/pages/data/` writes at build time and the
 * browser fetches. `tests/data-paths.test.ts` checks that each one has its page.
 */
export const dataPaths = {
  search: "/data/search.json",
  map: "/data/map.json",
  palette: "/data/palette.json",
  timeline: (year: string) => `/data/timeline/${year}.json`,
  context: (kind: "album" | "story" | "tag", id: string) =>
    `/data/context/${kind}/${encodeURIComponent(id)}.json`,
  download: (kind: "album" | "story", id: string) =>
    `/data/downloads/${kind}/${encodeURIComponent(id)}.json`,
  /** An unlisted section; its slug is made of characters a URL takes as they are. */
  unlistedDownload: (slug: string) => `/data/downloads/u/${slug}.json`,
};

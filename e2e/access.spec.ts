import { execFileSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "./fixtures/test.ts";
import {
  PEOPLE,
  allPhotos,
  hiddenPhotos,
  notesStory,
  openAlbum,
  photos,
  photosIn,
  privateAlbum,
  sectionPhotosIn,
  unlistedAlbum,
  unlistedStory,
  visibilityOf,
  years,
} from "./fixtures/content.ts";
import { E2E_ENV, ROOT } from "./env.ts";
import { collectProblems, grid, ids, photoId, unlistedSlugOf } from "./helpers";
import { CONTENT_DIR } from "./fixtures/build-content.ts";

/**
 * Access control, seen from the public site: nothing private or unlisted is anywhere a visitor
 * (or a crawler) can look, and the unlisted sections work on their own. The fixture has fictitious
 * people only (`e2e/fixtures/content.ts`).
 */

const names = Object.values(PEOPLE);
const hiddenIds = hiddenPhotos.map((photo) => photo.id);
const privateIds = allPhotos.filter((photo) => visibilityOf(photo) === "private").map((photo) => photo.id);
const unlistedSlugs = [unlistedSlugOf(unlistedAlbum.id), unlistedSlugOf(unlistedStory.id)];

async function text(request: import("@playwright/test").APIRequestContext, path: string): Promise<string> {
  const response = await request.get(path);
  expect(response.status(), path).toBe(200);
  return response.text();
}

test.describe("the public site", () => {
  test("has no private or unlisted photo, no person and no secret in any data file", async ({ request }) => {
    const paths = [
      "/data/search.json",
      "/data/map.json",
      "/data/palette.json",
      ...years.map((year) => `/data/timeline/${year}.json`),
      "/sitemap-index.xml",
      "/sitemap-0.xml",
      "/robots.txt",
      "/",
      "/albums/",
      "/stories/",
      "/tags/",
      "/tag/access/",
      "/data/context/tag/access.json",
      "/search/",
      "/map/",
    ];
    for (const path of paths) {
      const body = await text(request, path);
      for (const id of hiddenIds) expect(body, `${path} names ${id}`).not.toMatch(new RegExp(`(?<![\\w-])${id}(?![\\w-])`));
      for (const name of names) expect(body, `${path} names a person`).not.toContain(name);
      for (const slug of unlistedSlugs) expect(body, `${path} names a secret slug`).not.toContain(slug);
      expect(body, path).not.toMatch(/media-private|visibilityReasons|"faces"/);
      for (const entry of [privateAlbum, unlistedAlbum, unlistedStory]) {
        expect(body, `${path} names ${entry.id}`).not.toContain(entry.id);
      }
    }
  });

  test("lists exactly the public photos in the timeline data, and no person among the tags", async ({ request }) => {
    let count = 0;
    for (const year of years) {
      const tuples = JSON.parse(await text(request, `/data/timeline/${year}.json`)) as string[][];
      count += tuples.length;
    }
    expect(count).toBe(photos.length);
    const records = JSON.parse(await text(request, "/data/search.json")) as [...string[], string[]][];
    expect(records).toHaveLength(photos.length);
    const tags = records.flatMap((record) => record.filter(Array.isArray).flat() as string[]);
    for (const tag of tags) {
      expect(names.map((name) => name.toLowerCase())).not.toContain(tag.toLowerCase());
      expect(tag.toLowerCase()).not.toBe("private");
    }
    // A public photo of an allowed person is there, and is found without the person's name.
    const ada = photos.find((photo) => photo.people?.length === 1 && photo.people[0] === PEOPLE.ada);
    expect(ada).toBeDefined();
    expect(JSON.stringify(records)).toContain(ada?.id ?? "?");
  });

  test("answers 404 for every private or unlisted photo, album and story", async ({ request }) => {
    for (const id of hiddenIds) {
      expect((await request.get(`/photo/${id}/`)).status(), id).toBe(404);
    }
    for (const entry of [privateAlbum, unlistedAlbum]) {
      expect((await request.get(`/album/${entry.id}/`)).status(), entry.id).toBe(404);
    }
    expect((await request.get(`/story/${unlistedStory.id}/`)).status()).toBe(404);
  });

  test("lists albums and stories without the private and unlisted ones", async ({ page }) => {
    await page.goto("/albums/");
    await expect(page.getByRole("link", { name: new RegExp(openAlbum.title) })).toBeVisible();
    await expect(page.getByText(privateAlbum.title)).toHaveCount(0);
    await expect(page.getByText(unlistedAlbum.title)).toHaveCount(0);
    await page.goto("/stories/");
    await expect(page.getByRole("link", { name: new RegExp(notesStory.title) })).toBeVisible();
    await expect(page.getByText(unlistedStory.title)).toHaveCount(0);
  });

  test("shows a public album's public photos only, and its cover falls back", async ({ page }) => {
    const expected = ids(photosIn(openAlbum.folder));
    expect(expected.length).toBeGreaterThan(0);
    await page.goto(`/album/${openAlbum.id}/`);
    const hrefs = await grid.items(page).evaluateAll((items) => items.map((item) => item.getAttribute("href") ?? ""));
    expect(hrefs.map(photoId)).toEqual(expected);
    // The cover was private: the card and the social image use the first public photo.
    await page.goto("/albums/");
    const card = page.locator(`a[href="/album/${openAlbum.id}/"] img`);
    await expect(card).toHaveAttribute("src", new RegExp(`/${expected[0]}\\.`));
    await page.goto(`/album/${openAlbum.id}/`);
    await expect(page.locator('meta[property="og:image"]')).toHaveAttribute("content", new RegExp(`/${expected[0]}\\.`));
  });

  test("shows a public story without the cell of its private photo", async ({ page }) => {
    const stillThere = ids(photosIn(notesStory.folder));
    await page.goto(`/story/${notesStory.id}/`);
    const hrefs = await page.locator("a.cell.photo").evaluateAll((cells) => cells.map((cell) => cell.getAttribute("href") ?? ""));
    expect(hrefs.map(photoId)).toEqual(stillThere);
    const privateInStory = allPhotos.filter((photo) => photo.folder === notesStory.folder && !stillThere.includes(photo.id));
    expect(privateInStory.length).toBeGreaterThan(0);
    const html = await page.content();
    for (const photo of privateInStory) expect(html).not.toContain(photo.id);
  });

  test("keeps private photos out of search, the palette and the map", async ({ page }) => {
    await page.goto("/search/?q=access");
    const results = page.locator("#search-results .tl-item");
    await expect(results.first()).toBeVisible();
    const found = await results.evaluateAll((items) => items.map((item) => item.getAttribute("data-id") ?? ""));
    const expected = ids(photos.filter((photo) => photo.tags.includes("access")));
    expect([...found].sort()).toEqual([...expected].sort());
    for (const id of hiddenIds) expect(found).not.toContain(id);
    // A person's name finds nothing.
    await page.goto(`/search/?q=${encodeURIComponent(PEOPLE.ada)}`);
    await expect(page.locator("#search-status")).toContainText(/no photos|0/i);
  });

  test("does not index the unlisted sections: robots.txt and the sitemap", async ({ request }) => {
    // /u/ is NOT disallowed: a crawler that may not fetch a page cannot see its noindex. The pages say
    // noindex themselves (meta robots, asserted below) and the host adds X-Robots-Tag.
    expect(await text(request, "/robots.txt")).not.toMatch(/Disallow:\s*\/u/);
    // The normal build: the sitemap line, no blanket Disallow, no noindex meta (that is CHRONICLE_NOINDEX).
    expect(await text(request, "/robots.txt")).toBe(
      "User-agent: *\n\nSitemap: https://photos.paulbu.com/sitemap-index.xml\n",
    );
    expect(await text(request, "/sitemap-0.xml")).not.toContain("/u/");
  });

  test("has no private file in the public media folder", () => {
    const files = readdirSync(join(E2E_ENV.CHRONICLE_OUT_DIR, "media"), { recursive: true, encoding: "utf8" });
    for (const id of privateIds) {
      expect(files.some((file) => file.includes(`${id}.w`)), id).toBe(false);
    }
    // Unlisted files are in their own folder, under the slug.
    for (const photo of sectionPhotosIn(unlistedAlbum.folder)) {
      expect(files.some((file) => file.startsWith(`u/${unlistedSlugs[0]}/`) && file.includes(`${photo.id}.w`))).toBe(true);
    }
  });

  test("passes check:leaks", () => {
    const output = execFileSync(process.execPath, ["scripts/check-leaks.ts"], {
      cwd: ROOT,
      env: { ...process.env, ...E2E_ENV, CHRONICLE_CONTENT_DIR: CONTENT_DIR },
      encoding: "utf8",
    });
    expect(output).toContain("nothing leaks");
  });
});

test.describe("an unlisted album", () => {
  const slug = unlistedSlugOf(unlistedAlbum.id);
  const base = `/u/${slug}`;
  const shown = ids(sectionPhotosIn(unlistedAlbum.folder));

  test("opens under its secret address, not indexed, with no public canonical", async ({ page }) => {
    const problems = collectProblems(page);
    await page.goto(`${base}/`);
    await expect(page.getByRole("heading", { level: 1 })).toContainText(unlistedAlbum.title);
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", "noindex, nofollow");
    await expect(page.locator('meta[name="referrer"]')).toHaveAttribute("content", "no-referrer");
    await expect(page.locator('link[rel="canonical"]')).toHaveCount(0);
    await expect(page.locator('meta[property="og:url"]')).toHaveCount(0);
    // Only its own photos, the private one is not there, the links stay inside the section.
    const hrefs = await grid.items(page).evaluateAll((items) => items.map((item) => item.getAttribute("href") ?? ""));
    expect(hrefs.map(photoId)).toEqual(shown);
    for (const href of hrefs) expect(href.startsWith(`${base}/photo/`)).toBe(true);
    // The media comes from the section's folder and loads.
    const sources = await grid.items(page).locator("img").evaluateAll((images) => images.map((image) => image.getAttribute("src") ?? ""));
    for (const source of sources) expect(source).toContain(`/media/u/${slug}/`);
    await page.locator("img").first().scrollIntoViewIfNeeded();
    expect(problems).toEqual([]);
    // The rail of the public site is still there.
    await expect(page.getByRole("navigation").first()).toBeVisible();
  });

  test("copies its secret link", async ({ page, context }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.goto(`${base}/`);
    await page.getByRole("button", { name: "Copy link" }).click();
    await expect(page.locator("[data-copy-status]")).toHaveText("Link copied");
    expect(new URL(await page.evaluate(() => navigator.clipboard.readText())).pathname).toBe(`${base}/`);
  });

  test("steps through its own photos only, and Back returns to the section", async ({ page }) => {
    await page.goto(`${base}/photo/${shown[0]}/`);
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", "noindex, nofollow");
    await expect(page.locator('link[rel="canonical"]')).toHaveCount(0);
    await expect(page.locator("a[rel=next]")).toHaveAttribute("href", `${base}/photo/${shown[1]}/`);
    await expect(page.locator("a[rel=prev]")).toHaveAttribute("href", `${base}/photo/${shown.at(-1)}/`);
    await expect(page.locator("[data-back]")).toHaveAttribute("href", `${base}/`);
    const strip = await grid.filmstripLinks(page).evaluateAll((links) => links.map((link) => link.getAttribute("href") ?? ""));
    expect(strip.length).toBe(shown.length - 1);
    for (const href of strip) expect(href.startsWith(`${base}/photo/`)).toBe(true);
    await page.getByRole("button", { name: "Copy link" }).first().evaluate((button) => button.getAttribute("data-copy-link"));
    await expect(page.locator("[data-copy-link]").first()).toHaveAttribute("data-copy-link", new RegExp(`${base}/photo/${shown[0]}/$`));
    // Next, by key, stays in the section; a crafted `?in=` is ignored.
    await page.keyboard.press("ArrowRight");
    await expect(page).toHaveURL(new RegExp(`${base}/photo/${shown[1]}/$`));
  });

  test("never serves its private photo", async ({ request }) => {
    const privateOne = allPhotos.find((photo) => photo.folder === unlistedAlbum.folder && visibilityOf(photo) === "private");
    expect(privateOne).toBeDefined();
    expect((await request.get(`${base}/photo/${privateOne?.id}/`)).status()).toBe(404);
    expect((await request.get(`/photo/${shown[0]}/`)).status()).toBe(404);
  });
});

test.describe("an unlisted story", () => {
  const slug = unlistedSlugOf(unlistedStory.id);
  const base = `/u/${slug}`;
  const shown = ids(sectionPhotosIn(unlistedStory.folder));

  test("opens under its secret address with its photos linking inside the section", async ({ page }) => {
    const problems = collectProblems(page);
    await page.goto(`${base}/`);
    await expect(page.getByRole("heading", { level: 1 })).toContainText(unlistedStory.title);
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", "noindex, nofollow");
    await expect(page.locator('link[rel="canonical"]')).toHaveCount(0);
    const hrefs = await page.locator("a.cell.photo").evaluateAll((cells) => cells.map((cell) => cell.getAttribute("href") ?? ""));
    expect(hrefs.map(photoId)).toEqual(shown);
    for (const href of hrefs) expect(href).toBe(`${base}/photo/${photoId(href)}/`);
    expect(problems).toEqual([]);
    await page.locator("a.cell.photo").first().click();
    await expect(page).toHaveURL(new RegExp(`${base}/photo/${shown[0]}/$`));
    await expect(page.locator("[data-back]")).toHaveAttribute("href", `${base}/`);
  });
});

test("tags count and show public photos only", async ({ page }) => {
  const hidden = allPhotos.filter((photo) => !photos.includes(photo));
  await page.goto("/tags/");
  const cards = await page.locator(".card").allTextContents();
  const tags = [...new Set(photos.flatMap((photo) => photo.tags))].toSorted();
  expect(cards.map((text) => text.trim().replace(/\s+/g, " "))).toEqual(
    tags.map((tag) => `${tag} / ${photos.filter((photo) => photo.tags.includes(tag)).length}`),
  );
  expect(hidden.some((photo) => photo.tags.includes("access"))).toBe(true);
  const context = await (await page.request.get("/data/context/tag/access.json")).text();
  for (const photo of hidden) expect(context).not.toContain(`"${photo.id}"`);
});

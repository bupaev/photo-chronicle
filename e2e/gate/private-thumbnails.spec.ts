import type { BrowserContext, Locator, Page } from "@playwright/test";
import { expect, test } from "../fixtures/test.ts";
import { allPhotos, privateAlbum, visibilityOf } from "../fixtures/content.ts";
import { GATE_COOKIE, GATE_SHARES } from "../gate-env.ts";
import { clientIp, raw, signIn } from "./helpers.ts";

/**
 * Regression: thumbnails that the browser builds from the data files (the filmstrip of an album's
 * context, search results, the timeline's year files) must point at the private media folder for a
 * private photo, for a signed-in visitor and for a guest of a share. The wire tuple carries the media
 * folder (`dir`); without it every such thumbnail asked for `/media/<year>/...` and got a 404.
 */

const albumShare = GATE_SHARES.find((share) => share.name === "album");
const closed = allPhotos.filter((photo) => photo.folder === privateAlbum.folder);
const privateIds = allPhotos.filter((photo) => visibilityOf(photo) === "private").map((photo) => photo.id);

async function expectLoaded(images: Locator): Promise<void> {
  await expect(images.first()).toBeVisible();
  for (const image of await images.all()) {
    await image.scrollIntoViewIfNeeded();
    await expect
      .poll(() => image.evaluate((element: HTMLImageElement) => element.complete && element.naturalWidth))
      .toBeGreaterThan(0);
  }
}

async function asSession(context: BrowserContext, title: string): Promise<string> {
  const ip = clientIp(title);
  const value = await signIn("viewer", ip);
  await context.addCookies([
    { name: GATE_COOKIE, value, domain: "127.0.0.1", path: "/", secure: true, httpOnly: true, sameSite: "Lax" },
  ]);
  await context.setExtraHTTPHeaders({ "X-E2E-Client-IP": ip });
  return value;
}

async function filmstripOfAlbum(page: Page): Promise<void> {
  const first = closed[0];
  await page.goto(`/photo/${first?.id}/?in=album:${privateAlbum.id}`);
  // The context file replaces the strip: its thumbnails are built in the browser from the data.
  const images = page.locator("[data-filmstrip] ul:visible img");
  await expect(images.first()).toBeVisible();
  await expect.poll(() => images.count()).toBeGreaterThanOrEqual(closed.length);
  await expect.poll(() => images.first().evaluate((element: HTMLImageElement) => element.currentSrc)).toContain("/media/private/");
  await expectLoaded(images);
}

/** The folder (`dir`) of a timeline tuple: `[id, width, height, hash8, color, takenAt, alt, dir, duration]` (src/lib/grid/tuples.ts). */
const DIR = 7;

test.describe("thumbnails of private photos built in the browser", () => {
  test("signed in: the album's filmstrip, the search results and the timeline data", async ({ page, context }, info) => {
    const cookie = await asSession(context, info.title);
    await filmstripOfAlbum(page);

    await page.goto("/search/?q=access");
    const results = page.locator("#search-results .tl-item img");
    await expect.poll(() => results.count()).toBeGreaterThan(0);
    await expect.poll(() => results.evaluateAll((list) => list.some((image) => (image as HTMLImageElement).currentSrc.includes("/media/private/")))).toBe(true);
    await expectLoaded(results);

    const year = closed[0]?.takenAt.slice(0, 4);
    const tuples = JSON.parse((await raw(`/data/timeline/${year}.json`, { cookie })).body) as string[][];
    for (const tuple of tuples) expect(tuple[DIR] === "private/", tuple[0]).toBe(privateIds.includes(tuple[0] ?? ""));
  });

  test("a guest of a share: the shared album's filmstrip and its year data", async ({ page }) => {
    await page.goto(`/s/${albumShare?.id}`);
    await filmstripOfAlbum(page);
    const year = closed[0]?.takenAt.slice(0, 4);
    const tuples = JSON.parse((await raw(`/data/timeline/${year}.json`, { shareCookie: albumShare?.id ?? "" })).body) as string[][];
    for (const photo of closed) expect(tuples.find((tuple) => tuple[0] === photo.id)?.[DIR]).toBe("private/");
    // The public photos of that year carry no folder.
    expect(tuples.filter((tuple) => !closed.some((photo) => photo.id === tuple[0])).every((tuple) => tuple[DIR] === "")).toBe(true);
  });

  test("the public site's data names no private folder", async () => {
    for (const path of ["/data/search.json", "/data/map.json", `/data/timeline/${closed[0]?.takenAt.slice(0, 4)}.json`]) {
      expect((await raw(path)).body, path).not.toContain("private/");
    }
  });
});

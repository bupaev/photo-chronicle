import { expect, type APIRequestContext, type Page } from "@playwright/test";

/** A 1x1 transparent PNG: stands in for OpenStreetMap tiles, the only third-party request. */
const TILE = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64",
);

/** Keeps the map tests offline and deterministic. */
export async function stubTiles(page: Page): Promise<void> {
  await page.route("https://tile.openstreetmap.org/**", (route) =>
    route.fulfill({ status: 200, contentType: "image/png", body: TILE }),
  );
}

/** Console errors, uncaught exceptions and failed requests of a page, collected as they happen. */
export function collectProblems(page: Page): string[] {
  const problems: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") problems.push(`console: ${message.text()}`);
  });
  page.on("pageerror", (error) => problems.push(`exception: ${error.message}`));
  page.on("response", (response) => {
    if (response.status() >= 400) problems.push(`${response.status()} ${response.url()}`);
  });
  page.on("requestfailed", (request) => {
    const reason = request.failure()?.errorText ?? "";
    // A lazy image the visitor navigates away from is cancelled, which is not a failure.
    if (reason === "net::ERR_ABORTED") return;
    problems.push(`failed: ${request.url()} ${reason}`);
  });
  return problems;
}

/** Number of photos on the site, from the search data. */
export async function photoCount(request: APIRequestContext): Promise<number> {
  const response = await request.get("/data/search.json");
  expect(response.ok()).toBe(true);
  const records: unknown = await response.json();
  return Array.isArray(records) ? records.length : 0;
}

/** The first `href` on a page that starts with `prefix`. */
export async function firstHref(
  page: Page,
  path: string,
  prefix: string,
): Promise<string> {
  await page.goto(path);
  const href = await page.locator(`a[href^="${prefix}"]`).first().getAttribute("href");
  expect(href, `a link to ${prefix} on ${path}`).not.toBeNull();
  return href ?? "";
}

/** The id in `/photo/<id>/...`. */
export function photoId(url: string): string {
  const id = /\/photo\/([^/?]+)/.exec(url)?.[1];
  expect(id, `a photo URL: ${url}`).toBeDefined();
  return id ?? "";
}

export type PageType = { name: string; path: string };

/** One page of every kind the site has, with real content behind each. */
export async function pageTypes(page: Page): Promise<PageType[]> {
  const album = await firstHref(page, "/albums/", "/album/");
  const story = await firstHref(page, "/stories/", "/story/");
  const photo = await firstHref(page, "/", "/photo/");
  const albumPhoto = await firstHref(page, album, "/photo/");
  return [
    { name: "timeline", path: "/" },
    { name: "albums", path: "/albums/" },
    { name: "stories", path: "/stories/" },
    { name: "album", path: album },
    { name: "story", path: story },
    { name: "photo", path: photo },
    { name: "photo in album", path: albumPhoto },
    { name: "search", path: "/search/" },
    { name: "search results", path: "/search/?q=berlin" },
    { name: "map", path: "/map/" },
  ];
}

/** The key that opens the palette on this browser (Cmd on Apple platforms, else Ctrl). */
export async function paletteShortcut(page: Page): Promise<string> {
  const apple = await page.evaluate(() =>
    /Mac|iPhone|iPad|iPod/.test(navigator.userAgent),
  );
  return apple ? "Meta+k" : "Control+k";
}

/**
 * Waits for the URL, then for the new page's scripts: a key pressed between the navigation
 * commit and the page script running would be lost, which no visitor can do but a test can.
 */
export async function arrivedAt(page: Page, url: RegExp): Promise<void> {
  await expect(page).toHaveURL(url);
  await page.waitForLoadState("domcontentloaded");
  await expect(page.locator("html")).not.toHaveAttribute("data-context-pending", "");
}

/** Presses a key that navigates and waits until the next page is there and its scripts run. */
export async function pressAndArrive(page: Page, key: string): Promise<void> {
  const before = page.url();
  await page.keyboard.press(key);
  await expect(page).not.toHaveURL(before);
  await page.waitForLoadState("domcontentloaded");
  await expect(page.locator("html")).not.toHaveAttribute("data-context-pending", "");
}

/** Ids of the first landscape and the first portrait photo on the site, from the search data. */
export async function sampleOrientations(
  request: APIRequestContext,
): Promise<{ landscape: string; portrait: string }> {
  const response = await request.get("/data/search.json");
  expect(response.ok()).toBe(true);
  const records: unknown = await response.json();
  const rows = Array.isArray(records) ? records : [];
  let landscape = "";
  let portrait = "";
  for (const row of rows) {
    if (!Array.isArray(row)) continue;
    const [id, width, height] = row;
    if (typeof id !== "string" || typeof width !== "number") continue;
    if (typeof height !== "number") continue;
    if (width > height && landscape === "") landscape = id;
    if (height > width && portrait === "") portrait = id;
  }
  expect(landscape, "a landscape photo").not.toBe("");
  expect(portrait, "a portrait photo").not.toBe("");
  return { landscape, portrait };
}

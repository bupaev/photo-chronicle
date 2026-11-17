import { expect, type Page } from "@playwright/test";
import {
  BERLIN_QUERY,
  eventAlbum,
  newestPhoto,
  photosIn,
  story,
  type FixturePhoto,
} from "./fixtures/content.ts";

type Collection = { id: string };

export const albumPath = (album: Collection): string => `/album/${album.id}/`;
export const storyPath = (entry: Collection): string => `/story/${entry.id}/`;
export const photoPath = (id: string): string => `/photo/${id}/`;

/**
 * Handles on the markup that specs share, in one place: a rename touches this list, not every
 * spec. Prefer roles, labels and `data-` attributes; these are the few structural classes left.
 */
export const grid = {
  items: (page: Page) => page.locator(".tl-item"),
  firstGrid: (page: Page) => page.locator(".tl-grid").first(),
  filmstripLinks: (page: Page) => page.locator("[data-filmstrip] a"),
};

/** Ids of photos, in order. */
export const ids = (list: readonly FixturePhoto[]): string[] => list.map((photo) => photo.id);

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

/** The id in `/photo/<id>/...`. */
export function photoId(url: string): string {
  const id = /\/photo\/([^/?]+)/.exec(url)?.[1];
  expect(id, `a photo URL: ${url}`).toBeDefined();
  return id ?? "";
}

type PageType = { name: string; path: string };

/** One page of every kind the site has, with the synthetic content behind each. */
export function pageTypes(): PageType[] {
  return [
    { name: "timeline", path: "/" },
    { name: "albums", path: "/albums/" },
    { name: "stories", path: "/stories/" },
    { name: "album", path: albumPath(eventAlbum) },
    { name: "story", path: storyPath(story) },
    { name: "photo", path: photoPath(newestPhoto.id) },
    { name: "photo in album", path: photoPath(photosIn("berlin")[0]?.id ?? newestPhoto.id) },
    { name: "search", path: "/search/" },
    { name: "search results", path: `/search/?q=${BERLIN_QUERY}` },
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

/**
 * Plays what the browser does when a page comes back from the back/forward cache: `pageshow`
 * with `persisted` set. Playwright's Chromium runs with the real cache disabled, so the event
 * is dispatched by hand; the page is otherwise exactly as it was left.
 */
export async function restoreFromCache(page: Page): Promise<void> {
  await page.evaluate(() => {
    window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
  });
}

/** Plays the `pagehide` of a page that goes into the back/forward cache. */
export async function leaveToCache(page: Page): Promise<void> {
  await page.evaluate(() => {
    window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }));
  });
}

import { createHmac } from "node:crypto";
import { expect, type Page } from "@playwright/test";
import { E2E_ENV } from "./env.ts";
import {
  BERLIN_QUERY,
  COVER,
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
  /** Links of the filmstrip list that the viewport shows (the other list is hidden by CSS). */
  filmstripLinks: (page: Page) => page.locator("[data-filmstrip] ul:visible a"),
};

/**
 * Moves the focus to the next (or previous) control. Safari's Tab stops only at text fields unless
 * the visitor asks for more; Option+Tab always goes through every control.
 */
export async function pressTab(page: Page, { back = false } = {}): Promise<void> {
  const webkit = page.context().browser()?.browserType().name() === "webkit";
  await page.keyboard.press(`${webkit ? "Alt+" : ""}${back ? "Shift+" : ""}Tab`);
}

/** Ids of photos, in order. */
export const ids = (list: readonly FixturePhoto[]): string[] => list.map((photo) => photo.id);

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
    { name: "tags", path: "/tags/" },
    { name: "tag", path: `/tag/${COVER.tag}/` },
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

/**
 * Presses a key that steps to another photo and waits until that photo is in place: the address
 * changes at once, while the photo before it stays on screen until the next one can be painted.
 */
export async function pressAndArrive(page: Page, key: string): Promise<void> {
  const before = page.url();
  await page.keyboard.press(key);
  await expect(page).not.toHaveURL(before);
  await page.waitForLoadState("domcontentloaded");
  await expect(page.locator("html")).not.toHaveAttribute("data-context-pending", "");
  await expect(page.locator(".page")).toHaveAttribute("data-photo-id", photoId(page.url()));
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

/** What the visible filmstrip shows: the thumbnails in order and the slot of the outlined one. */
export async function stripState(page: Page): Promise<{ thumbs: string[]; slot: number }> {
  const items = page.locator("[data-filmstrip] ul:visible li");
  const thumbs = await items.evaluateAll((list) =>
    list.map((li) => li.querySelector("img")?.getAttribute("src") ?? ""),
  );
  const slot = await items.evaluateAll((list) =>
    list.findIndex((li) => li.querySelector("[aria-current=page]") !== null),
  );
  return { thumbs, slot };
}

/**
 * Steps through a sequence with ArrowRight (once round and one step more, so the wrap is
 * included) and checks the fixed filmstrip: the page of `capacity` photos aligned to multiples
 * of `capacity` (the last one ending at the last photo) stays while only the outline moves, and
 * the wrap lands on the first page with the outline on slot 0. Expects to start on the first photo.
 */
export async function expectFixedStrip(page: Page, total: number, capacity: number): Promise<void> {
  const shown = Math.min(total, capacity);
  const pages = new Map<number, string[]>();
  for (let step = 0; step <= total; step++) {
    const index = step % total;
    await expect(page.locator("[data-context-label]")).toHaveText(
      new RegExp(`· ${index + 1} / ${total}$`),
    );
    const start = Math.min(Math.floor(index / capacity) * capacity, total - shown);
    const { thumbs, slot } = await stripState(page);
    expect(thumbs, `thumbnails at ${index + 1}`).toHaveLength(shown);
    expect(new Set(thumbs).size).toBe(shown);
    expect(slot, `outline at ${index + 1}`).toBe(index - start);
    const seen = pages.get(start);
    if (seen) expect(thumbs, `same page at ${index + 1}`).toEqual(seen);
    else pages.set(start, thumbs);
    if (step < total) await pressAndArrive(page, "ArrowRight");
  }
  // The pass ended on the first photo again: slot 0 of the first page.
  expect((await stripState(page)).slot).toBe(0);
}

/**
 * The path segment of an unlisted section, computed from the documented formula
 * (`base64url(HMAC-SHA256(secret, "unlisted:" + id))`, 22 characters), independently of the
 * pipeline's code.
 */
export function unlistedSlugOf(collectionId: string): string {
  return createHmac("sha256", E2E_ENV.CHRONICLE_SECRET)
    .update(`unlisted:${collectionId}`)
    .digest("base64url")
    .slice(0, 22);
}

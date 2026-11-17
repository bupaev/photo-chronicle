import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures/test.ts";
import { eventAlbum, story } from "./fixtures/content.ts";
import { albumPath, arrivedAt, grid, paletteShortcut, storyPath } from "./helpers";

const backToAlbums = (page: Page) =>
  page.getByRole("link", { name: "Back to albums" });
const backToStories = (page: Page) =>
  page.getByRole("link", { name: "Back to stories" });

/** Where the page is scrolled to, once the browser has put it there. */
async function scrolledTo(page: Page, y: number): Promise<void> {
  await page.evaluate((top) => window.scrollTo(0, top), y);
  await expect.poll(() => page.evaluate(() => Math.round(window.scrollY))).toBe(y);
}

test("the album's back link sits above the heading, is named after the list and leads to it", async ({
  page,
}) => {
  await page.goto(albumPath(eventAlbum));
  const link = backToAlbums(page);
  await expect(link).toHaveText("Albums");
  await expect(link).toHaveAttribute("href", "/albums/");

  const linkBox = await link.boundingBox();
  const headingBox = await page.locator("h1").boundingBox();
  expect(linkBox && headingBox).toBeTruthy();
  // Above the heading, left-aligned with it (the arrow's side bearing is evened out).
  expect(linkBox?.y ?? 0).toBeLessThan(headingBox?.y ?? 0);
  expect(Math.abs((linkBox?.x ?? 0) - (headingBox?.x ?? 99))).toBeLessThanOrEqual(6);
  expect(linkBox?.height ?? 0).toBeGreaterThanOrEqual(44);

  await link.click();
  await expect(page).toHaveURL("/albums/");
});

test("Esc on an album that was opened directly goes to the list", async ({ page }) => {
  await page.goto(albumPath(eventAlbum));
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL("/albums/");
});

test("arriving from the list, Esc and the link go back through history and keep the scroll", async ({
  page,
}) => {
  // A short window, so that the list of three albums scrolls.
  await page.setViewportSize({ width: 1440, height: 260 });
  await page.goto("/albums/");
  await scrolledTo(page, 60);
  // Click where the card is on screen: a locator click would scroll the card into full view first.
  const card = await page.locator(`a[href="${albumPath(eventAlbum)}"]`).boundingBox();
  if (!card) throw new Error("The album card has no box");
  await page.mouse.click(card.x + card.width / 2, (Math.max(card.y, 0) + Math.min(card.y + card.height, 260)) / 2);
  await arrivedAt(page, new RegExp(`${albumPath(eventAlbum)}$`));

  await page.keyboard.press("Escape");
  await expect(page).toHaveURL("/albums/");
  await expect.poll(() => page.evaluate(() => Math.round(window.scrollY))).toBe(60);
  // History was used, not a new entry: forward leads to the album again.
  await page.goForward();
  await arrivedAt(page, new RegExp(`${albumPath(eventAlbum)}$`));

  await backToAlbums(page).click();
  await expect(page).toHaveURL("/albums/");
  await expect.poll(() => page.evaluate(() => Math.round(window.scrollY))).toBe(60);
});

test("Esc with the palette open on an album only closes the palette", async ({ page }) => {
  await page.goto(albumPath(eventAlbum));
  const dialog = page.locator("ui-dialog[data-palette] ui-dialog-content");
  await page.keyboard.press(await paletteShortcut(page));
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(page).toHaveURL(albumPath(eventAlbum));

  // Closed, Esc goes back as usual.
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL("/albums/");
});

test("the story's back link is visible on load, works, and fades out with the heading", async ({
  page,
}) => {
  await page.goto(storyPath(story));
  const link = backToStories(page);
  await expect(link).toBeVisible();
  await expect(link).toHaveText("Stories");
  const linkBox = await link.boundingBox();
  const headingBox = await page.locator("h1").boundingBox();
  expect(linkBox?.y ?? 0).toBeLessThan(headingBox?.y ?? 0);
  expect(Math.abs((linkBox?.x ?? 0) - (headingBox?.x ?? 99))).toBeLessThanOrEqual(6);

  // The point under the link reaches the link, not the band or the photo.
  const reachable = () =>
    page.evaluate(() => {
      const target = document.querySelector("[data-back-link]");
      const box = target?.getBoundingClientRect();
      if (!target || !box) return false;
      const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
      return hit !== null && target.contains(hit);
    });
  expect(await reachable()).toBe(true);

  await scrolledTo(page, 900);
  await expect(link).toBeHidden();
  expect(await reachable()).toBe(false);

  await scrolledTo(page, 0);
  await expect(link).toBeVisible();
  await link.click();
  await expect(page).toHaveURL("/stories/");
});

test("Esc on a story goes back to the list, through history when it came from there", async ({
  page,
}) => {
  await page.goto(storyPath(story));
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL("/stories/");

  await page.locator(`a[href="${storyPath(story)}"]`).click();
  await arrivedAt(page, new RegExp(`${storyPath(story)}$`));
  // Scrolled far down, where the heading is faded out, Esc still works.
  await scrolledTo(page, 900);
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL("/stories/");
  await page.goForward();
  await arrivedAt(page, new RegExp(`${storyPath(story)}$`));
});

test("photo, album, list: Esc steps out one level at a time", async ({ page }) => {
  await page.goto("/albums/");
  await page.locator(`a[href="${albumPath(eventAlbum)}"]`).click();
  await arrivedAt(page, new RegExp(`${albumPath(eventAlbum)}$`));
  await grid.items(page).first().click();
  await arrivedAt(page, /\/photo\/[^/]+\/\?in=album:/);

  await page.keyboard.press("Escape");
  // The album is loaded again: wait for its script, as a visitor's keypress would.
  await arrivedAt(page, new RegExp(`${albumPath(eventAlbum)}$`));
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL("/albums/");
  // Nothing further on the list.
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL("/albums/");
});

test("the shortcuts dialog lists Esc on albums and stories", async ({ page }) => {
  for (const path of [albumPath(eventAlbum), storyPath(story)]) {
    await page.goto(path);
    await page.keyboard.press("?");
    const dialog = page.locator("ui-dialog[data-shortcuts] ui-dialog-content");
    await expect(dialog).toContainText("Back to the list of albums or stories");
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(page).toHaveURL(path);
  }
});

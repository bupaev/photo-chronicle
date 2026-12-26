import { expect, test } from "./fixtures/test.ts";
import {
  TIMELINE_INITIAL,
  eventAlbum,
  newestPhoto,
  photosIn,
  timelineOrder,
} from "./fixtures/content.ts";
import { leaveToCache, paletteShortcut, photoPath, restoreFromCache } from "./helpers";

/**
 * A page restored from the back/forward cache is the old document, untouched. These specs play
 * the leave and the return by hand (`helpers.ts`) and check that nothing stale is shown.
 */

test("preferences changed on a later page are re-read when the page comes back", async ({
  page,
}) => {
  await page.goto("/");
  const html = page.locator("html");
  await expect(html).toHaveAttribute("data-grid-scale", "medium");
  // What a later page did: storage and the cookie change, this document hears nothing.
  await page.evaluate(() => {
    localStorage.setItem("pc:grid-scale", "large");
    localStorage.setItem("pc:grid-gap", "0");
    localStorage.setItem("pc:rail", "compact");
    localStorage.setItem("pc:info-panel", "open");
    document.cookie = "color-scheme=dark; path=/";
  });
  await expect(html).toHaveAttribute("data-grid-scale", "medium");
  await restoreFromCache(page);
  await expect(html).toHaveAttribute("data-grid-scale", "large");
  await expect(html).toHaveAttribute("data-grid-gap", "0");
  await expect(html).toHaveAttribute("data-rail", "compact");
  await expect(html).toHaveAttribute("data-info-panel", "open");
  await expect(html).toHaveAttribute("data-theme-setting", "dark");
  await expect(html).toHaveAttribute("data-color-scheme", "dark");
});

test("an open overlay does not survive leaving the page", async ({ page }) => {
  await page.goto("/");
  await page.keyboard.press(await paletteShortcut(page));
  await expect(page.locator("html")).toHaveAttribute("data-overlay", "palette");
  await leaveToCache(page);
  await expect(page.locator("html")).not.toHaveAttribute("data-overlay", /./);
  await restoreFromCache(page);
  await expect(page.locator("dialog[data-dialog=palette]")).not.toHaveAttribute("open", /.*/);
  // The page takes its shortcuts again.
  await page.keyboard.press("3");
  await expect(page.locator("html")).toHaveAttribute("data-grid-scale", "large");
});

test("a zoomed photo is back at fit after the page was left", async ({ page }) => {
  await page.goto(photoPath(newestPhoto.id));
  const figure = page.locator("figure.photo");
  await expect(figure.locator("img[data-photo-image]")).toHaveJSProperty("complete", true);
  await page.keyboard.press("z");
  await expect(page.locator("html")).toHaveAttribute("data-zoomed", "");
  await leaveToCache(page);
  await expect(page.locator("html")).not.toHaveAttribute("data-zoomed", "");
  expect(await figure.evaluate((node) => node.style.transform)).not.toMatch(/scale\((?!1\))/);
});

test("the copy-link message and the context-pending state are cleared", async ({ page }) => {
  const inAlbum = photosIn(eventAlbum.folder)[1]?.id ?? newestPhoto.id;
  await page.goto(`${photoPath(inAlbum)}?in=album:${eventAlbum.id}`);
  await expect(page.locator("[data-context-label]")).not.toBeEmpty();
  await page.locator("[data-copy-link]").first().click();
  await expect(page.locator("[data-copy-status]")).not.toBeEmpty();
  await page.evaluate(() => document.documentElement.setAttribute("data-context-pending", ""));
  await leaveToCache(page);
  await expect(page.locator("[data-copy-status]")).toBeEmpty();
  await page.evaluate(() => document.documentElement.setAttribute("data-context-pending", ""));
  await restoreFromCache(page);
  await expect(page.locator("html")).not.toHaveAttribute("data-context-pending", "");
});

test("the timeline's found-photo outline is removed when the page is left", async ({ page }) => {
  const id = timelineOrder()[TIMELINE_INITIAL + 5]?.id ?? "";
  await page.goto(`/?at=${id}`);
  const item = page.locator(`.tl-item[data-id="${id}"]`);
  await expect(item).toHaveClass(/is-found/);
  // In one step, so the two seconds of the outline cannot run out in between.
  const outlined = await page.evaluate((photo) => {
    window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }));
    return document.querySelector(`.tl-item[data-id="${photo}"]`)?.classList.contains("is-found");
  }, id);
  expect(outlined).toBe(false);
});

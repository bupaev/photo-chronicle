import { expect, test } from "./fixtures/test.ts";
import { eventAlbum } from "./fixtures/content.ts";
import { albumPath, arrivedAt, grid, pressAndArrive } from "./helpers";

test("a photo opened from the timeline: arrows move on, Back restores the scroll", async ({
  page,
}) => {
  await page.goto("/");
  await page.evaluate(() => window.scrollTo(0, 1500));
  await expect.poll(() => page.evaluate(() => Math.round(window.scrollY))).toBe(1500);

  // Open the photo in the middle of the screen.
  const point = await page.evaluate(() => {
    const item = document
      .elementFromPoint(window.innerWidth / 2, window.innerHeight / 2)
      ?.closest(".tl-item");
    return item ? { href: item.getAttribute("href") } : null;
  });
  expect(point?.href).toMatch(/^\/photo\//);
  await page.mouse.click(720, 450);
  await arrivedAt(page, /\/photo\/[^/]+\/$/);
  const first = new URL(page.url()).pathname;

  await pressAndArrive(page, "ArrowRight");
  expect(new URL(page.url()).pathname).not.toBe(first);
  await pressAndArrive(page, "ArrowRight");
  await pressAndArrive(page, "ArrowLeft");
  await expect(page.locator("[data-context-label]")).toBeEmpty();

  // Esc is Back: through all the photo pages to the timeline, at the same scroll position.
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL(/\/$/);
  // The browser restores the position once the page is laid out, and the layout settles after the
  // first paint: wait for the position, not for a moment.
  await expect
    .poll(() => page.evaluate(() => Math.abs(window.scrollY - 1500)), { timeout: 10_000 })
    .toBeLessThan(10);
});

test("the photo page has a canonical link without the context", async ({ page }) => {
  await page.goto(albumPath(eventAlbum));
  await grid.items(page).first().click();
  await expect(page).toHaveURL(/\?in=album:/);
  const canonical = await page.locator('link[rel="canonical"]').getAttribute("href");
  expect(canonical).toMatch(/\/photo\/[^/?]+\/$/);
});

import { expect, test } from "@playwright/test";
import { arrivedAt, photoId } from "./helpers";

test("album to photo: next stays in the album and Back returns to it", async ({
  page,
}) => {
  await page.goto("/albums/");
  await page.locator('a[href^="/album/"]').first().click();
  await expect(page).toHaveURL(/\/album\/[^/]+\/$/);
  const albumPath = new URL(page.url()).pathname;

  // The album's photos in the order of the page (oldest first).
  const hrefs = await page
    .locator(".tl-item")
    .evaluateAll((items) => items.map((item) => item.getAttribute("href") ?? ""));
  expect(hrefs.length).toBeGreaterThan(2);
  const ids = hrefs.map(photoId);
  expect(hrefs[0]).toContain("?in=album:");

  await page.locator(".tl-item").first().click();
  await arrivedAt(page, new RegExp(`/photo/${ids[0]}/\\?in=album:`));
  const label = page.locator("[data-context-label]");
  await expect(label).toHaveText(new RegExp(`· 1 / ${ids.length}$`));
  await expect(page.locator("[data-back]")).toHaveAttribute("href", albumPath);
  await expect(page.locator("[data-back]")).toHaveAccessibleName(/^Back to album /);
  await expect(page.locator("a[rel=prev]")).toBeHidden();

  // The filmstrip is the album's too.
  const strip = await page
    .locator(".filmstrip a")
    .evaluateAll((links) => links.map((link) => link.getAttribute("href") ?? ""));
  expect(strip.map(photoId)).toEqual(ids.slice(1, 4));

  await page.keyboard.press("ArrowRight");
  await arrivedAt(page, new RegExp(`/photo/${ids[1]}/\\?in=album:`));
  await expect(label).toHaveText(new RegExp(`· 2 / ${ids.length}$`));
  await page.keyboard.press("ArrowLeft");
  await arrivedAt(page, new RegExp(`/photo/${ids[0]}/`));

  await page.locator("[data-back]").click();
  await expect(page).toHaveURL(new RegExp(`${albumPath}$`));
});

test("a photo that is not in the context falls back to the timeline", async ({
  page,
}) => {
  await page.goto("/albums/");
  const albumHref = await page.locator('a[href^="/album/"]').first().getAttribute("href");
  const albumId = /\/album\/([^/]+)\//.exec(albumHref ?? "")?.[1] ?? "";
  // The newest photo of the timeline is not in the oldest-first... any album: use a bogus id.
  await page.goto("/");
  const first = await page.locator(".tl-item").first().getAttribute("href");
  await page.goto(`${first}?in=album:no-such-album-${albumId}`);
  await expect(page.locator("html")).not.toHaveAttribute("data-context-pending", "");
  await expect(page.locator("[data-context-label]")).toBeEmpty();
  await expect(page.locator("[data-back]")).toHaveAttribute("href", "/");
});

import { expect, test } from "./fixtures/test.ts";
import { eventAlbum, photosIn } from "./fixtures/content.ts";
import { albumPath, arrivedAt, grid, ids, photoId, photoPath } from "./helpers";

const albumPhotos = ids(photosIn(eventAlbum.folder));

test("album to photo: next stays in the album and Back returns to it", async ({ page }) => {
  await page.goto("/albums/");
  await page.locator(`a[href="${albumPath(eventAlbum)}"]`).click();
  await expect(page).toHaveURL(albumPath(eventAlbum));

  // The album's photos in the order of the page (oldest first).
  const hrefs = await grid
    .items(page)
    .evaluateAll((items) => items.map((item) => item.getAttribute("href") ?? ""));
  expect(hrefs.map(photoId)).toEqual(albumPhotos);
  expect(hrefs[0]).toContain("?in=album:");

  await grid.items(page).first().click();
  await arrivedAt(page, new RegExp(`/photo/${albumPhotos[0]}/\\?in=album:`));
  const label = page.locator("[data-context-label]");
  await expect(label).toHaveText(new RegExp(`· 1 / ${albumPhotos.length}$`));
  await expect(page.locator("[data-back]")).toHaveAttribute("href", albumPath(eventAlbum));
  await expect(page.locator("[data-back]")).toHaveAccessibleName(
    new RegExp(`^Back to album ${eventAlbum.title}`),
  );
  // The first photo's previous wraps to the last one of the album.
  await expect(page.locator("a[rel=prev]")).toHaveAttribute(
    "href",
    new RegExp(`/photo/${albumPhotos.at(-1)}/\\?in=album:`),
  );

  // The filmstrip is the album's too: its first page, the outline on the first photo.
  const strip = await grid
    .filmstripLinks(page)
    .evaluateAll((links) => links.map((link) => link.getAttribute("href") ?? ""));
  expect(strip.map(photoId)).toEqual(albumPhotos.slice(1, 7));

  await page.keyboard.press("ArrowRight");
  await arrivedAt(page, new RegExp(`/photo/${albumPhotos[1]}/\\?in=album:`));
  await expect(label).toHaveText(new RegExp(`· 2 / ${albumPhotos.length}$`));
  await page.keyboard.press("ArrowLeft");
  await arrivedAt(page, new RegExp(`/photo/${albumPhotos[0]}/`));

  await page.locator("[data-back]").click();
  await expect(page).toHaveURL(albumPath(eventAlbum));
});

test("a photo that is not in the context falls back to the timeline", async ({ page }) => {
  await page.goto(`${photoPath(albumPhotos[0] ?? "")}?in=album:no-such-album`);
  await expect(page.locator("html")).not.toHaveAttribute("data-context-pending", "");
  await expect(page.locator("[data-context-label]")).toBeEmpty();
  await expect(page.locator("[data-back]")).toHaveAttribute("href", "/");
});

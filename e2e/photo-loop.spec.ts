import { expect, test } from "./fixtures/test.ts";
import { eventAlbum, photosIn, searchMatches, story, timelineOrder } from "./fixtures/content.ts";
import { arrivedAt, ids, photoId, photoPath, pressAndArrive, storyPath } from "./helpers";

const albumPhotos = ids(photosIn(eventAlbum.folder));
const timeline = ids(timelineOrder());

test("the timeline wraps in the static links, with names that say so", async ({ page }) => {
  await page.goto(photoPath(timeline[0] ?? ""));
  const prev = page.locator("a[rel=prev]");
  await expect(prev).toHaveAttribute("href", photoPath(timeline.at(-1) ?? ""));
  await expect(prev).toHaveAccessibleName("Previous photo — go to the last");
  await expect(page.locator("a[rel=next]")).toHaveAccessibleName("Next photo");
  // The filmstrip continues with the other end.
  const strip = await page
    .locator("[data-filmstrip] li:not(:has(.current)) a")
    .evaluateAll((links) => links.map((link) => link.getAttribute("href") ?? ""));
  expect(strip.map(photoId)).toEqual([...timeline.slice(-3), ...timeline.slice(1, 4)]);

  await page.goto(photoPath(timeline.at(-1) ?? ""));
  const next = page.locator("a[rel=next]");
  await expect(next).toHaveAttribute("href", photoPath(timeline[0] ?? ""));
  await expect(next).toHaveAccessibleName("Next photo — back to the first");
});

test("the arrow keys wrap around on the timeline", async ({ page }) => {
  await page.goto(photoPath(timeline[0] ?? ""));
  await pressAndArrive(page, "ArrowLeft");
  expect(photoId(page.url())).toBe(timeline.at(-1));
  await pressAndArrive(page, "ArrowRight");
  expect(photoId(page.url())).toBe(timeline[0]);
});

test("an album wraps from the last photo to the first and back", async ({ page }) => {
  await page.goto(`${photoPath(albumPhotos.at(-1) ?? "")}?in=album:${eventAlbum.id}`);
  await expect(page.locator("[data-context-label]")).toHaveText(
    new RegExp(`· ${albumPhotos.length} / ${albumPhotos.length}$`),
  );
  await expect(page.locator("a[rel=next]")).toHaveAccessibleName(
    "Next photo — back to the first",
  );
  await page.locator("a[rel=next]").click({ position: { x: 10, y: 20 } });
  await arrivedAt(page, new RegExp(`/photo/${albumPhotos[0]}/\\?in=album:`));
  await expect(page.locator("[data-context-label]")).toHaveText(
    new RegExp(`· 1 / ${albumPhotos.length}$`),
  );
  await pressAndArrive(page, "ArrowLeft");
  expect(photoId(page.url())).toBe(albumPhotos.at(-1));
});

test("a story wraps too", async ({ page }) => {
  await page.goto(storyPath(story));
  const hrefs = await page
    .locator('a[href^="/photo/"]')
    .evaluateAll((links) => links.map((link) => link.getAttribute("href") ?? ""));
  const first = hrefs[0] ?? "";
  await page.goto(first);
  await expect(page.locator("[data-context-label]")).not.toBeEmpty();
  await expect(page.locator("a[rel=prev]")).toHaveAccessibleName(
    "Previous photo — go to the last",
  );
  await pressAndArrive(page, "ArrowLeft");
  expect(page.url()).toContain("?in=story:");
  await expect(page.locator("a[rel=next]")).toHaveAccessibleName(
    "Next photo — back to the first",
  );
});

test("a sequence of one photo has no previous or next", async ({ page }) => {
  // The literal id finds exactly this photo.
  const only = photosIn("berlin")[0]?.id ?? "";
  expect(searchMatches(only)).toHaveLength(1);
  await page.goto(`${photoPath(only)}?in=search:q%3D${encodeURIComponent(only)}`);
  await expect(page.locator("html")).not.toHaveAttribute("data-context-pending", "");
  await expect(page.locator("[data-context-label]")).toHaveText(/· 1 \/ 1$/);
  await expect(page.locator("a[rel=prev]")).toBeHidden();
  await expect(page.locator("a[rel=next]")).toBeHidden();
  await page.keyboard.press("ArrowRight");
  await expect(page).toHaveURL(new RegExp(`/photo/${only}/`));
});

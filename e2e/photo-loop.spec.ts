import { expect, test } from "./fixtures/test.ts";
import {
  eventAlbum,
  photosIn,
  placeAlbum,
  searchMatches,
  story,
  timelineOrder,
} from "./fixtures/content.ts";
import {
  arrivedAt,
  expectFixedStrip,
  ids,
  photoId,
  photoPath,
  pressAndArrive,
  storyPath,
  stripState,
} from "./helpers";

const albumPhotos = ids(photosIn(eventAlbum.folder));
const timeline = ids(timelineOrder());

test("the timeline wraps in the static links, with names that say so", async ({ page }) => {
  await page.goto(photoPath(timeline[0] ?? ""));
  const prev = page.locator("a[rel=prev]");
  await expect(prev).toHaveAttribute("href", photoPath(timeline.at(-1) ?? ""));
  await expect(prev).toHaveAccessibleName("Previous photo — go to the last");
  await expect(page.locator("a[rel=next]")).toHaveAccessibleName("Next photo");
  // The filmstrip is the first page of the timeline, with the outline on its first slot.
  const strip = await page
    .locator("[data-filmstrip] ul:visible li:not(:has(.current)) a")
    .evaluateAll((links) => links.map((link) => link.getAttribute("href") ?? ""));
  expect(strip.map(photoId)).toEqual(timeline.slice(1, 7));
  expect((await stripState(page)).slot).toBe(0);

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

test("a short sequence shows all its photos, always the same, and only the outline moves", async ({
  page,
}) => {
  const short = ids(photosIn("cafe"));
  expect(short.length).toBeLessThanOrEqual(7);
  await page.goto(`${photoPath(short[0] ?? "")}?in=album:${placeAlbum.id}`);
  await arrivedAt(page, /\?in=album:/);
  await expectFixedStrip(page, short.length, 7);
});

test("a long sequence pages the strip and the outline moves through the page", async ({ page }) => {
  await page.goto(`${photoPath(albumPhotos[0] ?? "")}?in=album:${eventAlbum.id}`);
  await arrivedAt(page, /\?in=album:/);
  expect(albumPhotos.length).toBeGreaterThan(7);
  await expectFixedStrip(page, albumPhotos.length, 7);
});

test("the timeline strip is fixed too and its outline wraps to the first slot", async ({
  page,
}) => {
  await page.goto(photoPath(timeline[5] ?? ""));
  const first = await stripState(page);
  expect(first.slot).toBe(5);
  await pressAndArrive(page, "ArrowRight");
  const second = await stripState(page);
  expect(second.thumbs).toEqual(first.thumbs);
  expect(second.slot).toBe(6);
  await pressAndArrive(page, "ArrowRight");
  // The next page starts at the seventh photo with the outline on its first slot.
  const next = await stripState(page);
  expect(next.thumbs).not.toEqual(first.thumbs);
  expect(next.slot).toBe(0);
  await pressAndArrive(page, "ArrowLeft");
  expect((await stripState(page)).slot).toBe(6);
  // From the first photo back to the last wraps to the last page.
  await page.goto(photoPath(timeline[0] ?? ""));
  await pressAndArrive(page, "ArrowLeft");
  expect(photoId(page.url())).toBe(timeline.at(-1));
  const last = await stripState(page);
  expect(last.slot).toBe(6);
  await pressAndArrive(page, "ArrowRight");
  expect(photoId(page.url())).toBe(timeline[0]);
  expect((await stripState(page)).slot).toBe(0);
});

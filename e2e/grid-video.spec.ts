import { expect, test } from "./fixtures/test.ts";
import type { Locator, Page } from "@playwright/test";
import { TIMELINE_INITIAL, publicClip, timelineOrder } from "./fixtures/content.ts";
import { paletteShortcut, photoPath } from "./helpers";

/**
 * A video in the grid views (docs/ui-spec.md, "Video in the grids"): the duration badge, the name
 * that says "video", and the hover scrub through the sprite. The fixture clip lasts 2 s.
 */
const BADGE = "0:02";
const NAME = `${publicClip.title}, video, ${BADGE}`;

function spriteRequests(page: Page): string[] {
  const urls: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes(".sprite.")) urls.push(request.url());
  });
  return urls;
}

/** The pixel offsets of a tile's left edge and right edge, inside it, for moving the mouse. */
async function moveTo(page: Page, tile: Locator, share: number): Promise<void> {
  const box = await tile.boundingBox();
  if (!box) throw new Error("the tile has no box");
  await page.mouse.move(box.x + box.width * share, box.y + box.height / 2);
}

const position = (tile: Locator): Promise<string> =>
  tile.locator(".tl-scrub").evaluate((element) => getComputedStyle(element).backgroundPosition);

test.describe("the clip in the results grid", () => {
  const tile = (page: Page): Locator => page.locator(`#search-results .tl-item[data-id="${publicClip.id}"]`);

  test("has a duration badge and a name that says video", async ({ page }) => {
    await page.goto("/search/?q=clip");
    await expect(tile(page).locator(".video-badge")).toHaveText(BADGE);
    await expect(tile(page).locator(".video-badge")).toHaveAttribute("aria-hidden", "true");
    await expect(tile(page)).toHaveAccessibleName(NAME);
    await expect(page.getByRole("link", { name: NAME })).toHaveCount(1);
  });

  test("scrubs: the sprite is fetched on the first hover and the frame follows the mouse", async ({ page }) => {
    const sprites = spriteRequests(page);
    await page.goto("/search/?q=clip");
    const clip = tile(page);
    await expect(clip).toBeVisible();
    expect(sprites).toEqual([]);

    await moveTo(page, clip, 0.03);
    await expect(clip.locator(".tl-scrub")).toHaveCount(1);
    expect(sprites).toHaveLength(1);
    expect(sprites[0]).toMatch(/\.sprite\.[0-9a-f]{8}\.jpg$/);
    await expect.poll(() => position(clip)).toBe("0% 0%");
    // The poster stays in the tile under the overlay.
    await expect(clip.locator("img")).toHaveCount(1);

    await moveTo(page, clip, 0.5);
    await expect.poll(() => position(clip)).toBe("50% 50%");
    await moveTo(page, clip, 0.97);
    await expect.poll(() => position(clip)).toBe("100% 100%");
    await expect(clip.locator(".tl-scrub-line")).toHaveCSS("transform", "matrix(1, 0, 0, 1, 0, 0)");

    // Leaving resets; hovering again does not fetch the sprite again.
    await page.mouse.move(2, 2);
    await expect(clip.locator(".tl-scrub")).toHaveCount(0);
    await expect(clip.locator(".tl-scrub-line")).toHaveCount(0);
    await moveTo(page, clip, 0.2);
    await expect(clip.locator(".tl-scrub")).toHaveCount(1);
    expect(sprites).toHaveLength(1);
  });

  test("does not change the size of the tile", async ({ page }) => {
    await page.goto("/search/?q=clip");
    const clip = tile(page);
    const before = await clip.boundingBox();
    await moveTo(page, clip, 0.4);
    await expect(clip.locator(".tl-scrub")).toHaveCount(1);
    expect(await clip.boundingBox()).toEqual(before);
  });

  test("does nothing with reduced motion", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    const sprites = spriteRequests(page);
    await page.goto("/search/?q=clip");
    await moveTo(page, tile(page), 0.4);
    await page.mouse.move(0, 0);
    await moveTo(page, tile(page), 0.6);
    await expect(tile(page).locator(".tl-scrub")).toHaveCount(0);
    expect(sprites).toEqual([]);
  });

  test("is dropped when the page comes back from the back/forward cache", async ({ page }) => {
    await page.goto("/search/?q=clip");
    await moveTo(page, tile(page), 0.4);
    await expect(tile(page).locator(".tl-scrub")).toHaveCount(1);
    await page.evaluate(() => {
      window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
    });
    await expect(tile(page).locator(".tl-scrub")).toHaveCount(0);
  });
});

test("a photo tile has no badge, no sprite and no scrub", async ({ page }) => {
  const sprites = spriteRequests(page);
  await page.goto("/search/?q=berlin");
  const first = page.locator("#search-results .tl-item").first();
  await expect(first).toBeVisible();
  await expect(first.locator(".video-badge")).toHaveCount(0);
  await expect(first).not.toHaveAttribute("data-sprite", /.*/);
  await moveTo(page, first, 0.5);
  await expect(first.locator(".tl-scrub")).toHaveCount(0);
  expect(sprites).toEqual([]);
});

test("a clip the timeline adds later scrubs too", async ({ page }) => {
  expect(timelineOrder().findIndex((photo) => photo.id === publicClip.id)).toBeGreaterThan(TIMELINE_INITIAL);
  const sprites = spriteRequests(page);
  await page.goto(`/?at=${publicClip.id}`);
  const clip = page.locator(`.tl-item[data-id="${publicClip.id}"]`);
  await expect(clip.locator(".video-badge")).toHaveText(BADGE);
  await expect(clip).toHaveAccessibleName(NAME);
  await expect(clip).not.toHaveClass(/is-found/, { timeout: 5000 });

  await moveTo(page, clip, 0.03);
  await expect.poll(() => position(clip)).toBe("0% 0%");
  await moveTo(page, clip, 0.97);
  await expect.poll(() => position(clip)).toBe("100% 100%");
  expect(sprites).toHaveLength(1);
});

test("the filmstrip and the palette show the badge on a clip", async ({ page }) => {
  await page.goto(photoPath(publicClip.id));
  await expect(page.locator("[data-filmstrip] ul:visible .video-badge")).toHaveText(BADGE);

  await page.keyboard.press(await paletteShortcut(page));
  const dialog = page.locator("ui-dialog[data-palette] ui-dialog-content");
  await expect(dialog.locator("[data-palette-message]")).toBeHidden();
  await dialog.locator("input").fill("clip");
  const row = dialog.locator(`ui-command-item[value="photo:${publicClip.id}"]`);
  await expect(row.locator(".video-badge")).toHaveText(BADGE);
  await expect(row.locator("a")).toHaveAccessibleName(new RegExp(`video, ${BADGE}$`));
});

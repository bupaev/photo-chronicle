import { expect, test } from "./fixtures/test.ts";
import { publicClip } from "./fixtures/content.ts";

/** On a touch screen the grid shows the badge and never fetches a sprite (no hover, no scrub). */
test("a clip has its badge and no sprite is fetched on a touch screen", async ({ page }) => {
  const sprites: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes(".sprite.")) sprites.push(request.url());
  });
  await page.goto("/search/?q=clip");
  const clip = page.locator(`#search-results .tl-item[data-id="${publicClip.id}"]`);
  await expect(clip.locator(".video-badge")).toHaveText("0:02");
  await clip.tap();
  await expect(page).toHaveURL(new RegExp(`/photo/${publicClip.id}/`));
  expect(sprites).toEqual([]);
});

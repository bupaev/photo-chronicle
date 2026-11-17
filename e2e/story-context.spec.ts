import { expect, test } from "./fixtures/test.ts";
import { story } from "./fixtures/content.ts";
import { arrivedAt, photoId, storyPath } from "./helpers";

test("story to photo keeps the order of the story", async ({ page }) => {
  await page.goto("/stories/");
  await page.locator(`a[href="${storyPath(story)}"]`).click();
  await expect(page).toHaveURL(storyPath(story));

  const hrefs = await page
    .locator('a[href^="/photo/"]')
    .evaluateAll((links) => links.map((link) => link.getAttribute("href") ?? ""));
  // Each photo once, in the order they appear in the text.
  const ids = [...new Set(hrefs.map(photoId))];
  expect(ids).toHaveLength(story.photoCount);
  expect(hrefs[0]).toContain("?in=story:");

  await page.locator('a[href^="/photo/"]').first().click();
  await arrivedAt(page, new RegExp(`/photo/${ids[0]}/\\?in=story:`));
  await expect(page.locator("[data-context-label]")).toHaveText(
    new RegExp(`· 1 / ${ids.length}$`),
  );

  await page.keyboard.press("ArrowRight");
  await arrivedAt(page, new RegExp(`/photo/${ids[1]}/\\?in=story:`));
  await page.keyboard.press("ArrowRight");
  await arrivedAt(page, new RegExp(`/photo/${ids[2]}/\\?in=story:`));

  await expect(page.locator("[data-back]")).toHaveAccessibleName(new RegExp(`^Back to story ${story.title}`));
  await page.locator("[data-back]").click();
  await expect(page).toHaveURL(storyPath(story));
});

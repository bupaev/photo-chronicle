import { expect, test } from "@playwright/test";
import { arrivedAt, photoId } from "./helpers";

test("story to photo keeps the order of the story", async ({ page }) => {
  await page.goto("/stories/");
  await page.locator('a[href^="/story/"]').first().click();
  await expect(page).toHaveURL(/\/story\/[^/]+\/$/);
  const storyPath = new URL(page.url()).pathname;

  const hrefs = await page
    .locator('a[href^="/photo/"]')
    .evaluateAll((links) => links.map((link) => link.getAttribute("href") ?? ""));
  // Each photo once, in the order they appear in the text.
  const ids = [...new Set(hrefs.map(photoId))];
  expect(ids.length).toBeGreaterThan(2);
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

  await expect(page.locator("[data-back]")).toHaveAccessibleName(/^Back to story /);
  await page.locator("[data-back]").click();
  await expect(page).toHaveURL(new RegExp(`${storyPath}$`));
});

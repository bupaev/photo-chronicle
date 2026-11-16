import { expect, test } from "@playwright/test";
import { pageTypes } from "./helpers";

test("no page type scrolls horizontally at 375 px", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  for (const type of await pageTypes(page)) {
    await page.goto(type.path);
    await page.waitForLoadState("networkidle");
    const { scrollWidth, clientWidth } = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    }));
    expect(scrollWidth, `${type.name} (${type.path})`).toBeLessThanOrEqual(clientWidth);
  }
});

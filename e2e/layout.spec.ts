import { expect, test } from "./fixtures/test.ts";
import { pageTypes } from "./helpers";

test("no page type scrolls horizontally at 375 px", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  for (const type of pageTypes()) {
    await page.goto(type.path);
    await page.waitForLoadState("networkidle");
    const { scrollWidth, clientWidth } = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    }));
    expect(scrollWidth, `${type.name} (${type.path})`).toBeLessThanOrEqual(clientWidth);
  }
});

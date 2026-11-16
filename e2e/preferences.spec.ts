import { expect, test } from "@playwright/test";

test("the keys 1, 2 and 3 choose the grid scale", async ({ page }) => {
  await page.goto("/");
  const html = page.locator("html");
  await page.keyboard.press("3");
  await expect(html).toHaveAttribute("data-grid-scale", "large");
  await page.keyboard.press("1");
  await expect(html).toHaveAttribute("data-grid-scale", "small");
  await page.keyboard.press("2");
  await expect(html).toHaveAttribute("data-grid-scale", "medium");
});

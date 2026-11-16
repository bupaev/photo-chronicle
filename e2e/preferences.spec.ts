import { expect, test } from "@playwright/test";

test("grid scale and theme persist across a reload", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/");
  const html = page.locator("html");
  await expect(html).toHaveAttribute("data-grid-scale", "medium");
  await expect(html).toHaveAttribute("data-theme-setting", "system");

  // Grid scale through the control in the rail.
  await page.locator(".controls--rail ui-segmented-control-item[value=small]").click();
  await expect(html).toHaveAttribute("data-grid-scale", "small");

  // Theme: System -> Light -> Dark, with the visible word and the name in step.
  const toggle = page.locator(".controls--rail [data-theme-toggle]");
  await expect(toggle).toContainText("System");
  await expect(toggle).toHaveAccessibleName(/^System theme/);
  await toggle.click();
  await expect(toggle).toContainText("Light");
  await expect(toggle).toHaveAccessibleName(/^Light theme/);
  await toggle.click();
  await expect(toggle).toContainText("Dark");
  await expect(toggle).toHaveAccessibleName(/^Dark theme/);
  await expect(html).toHaveAttribute("data-color-scheme", "dark");

  await page.reload();
  await expect(html).toHaveAttribute("data-grid-scale", "small");
  await expect(html).toHaveAttribute("data-color-scheme", "dark");
  await expect(html).toHaveAttribute("data-theme-setting", "dark");

  // Third press: back to System, which removes the cookie and follows the device live.
  await page.locator(".controls--rail [data-theme-toggle]").click();
  await expect(html).toHaveAttribute("data-theme-setting", "system");
  await expect(html).toHaveAttribute("data-color-scheme", "light");
  expect(
    (await page.context().cookies()).some((cookie) => cookie.name === "color-scheme"),
  ).toBe(false);
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(html).toHaveAttribute("data-color-scheme", "dark");
});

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

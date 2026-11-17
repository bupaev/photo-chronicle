import { expect, test } from "@playwright/test";

test("the bottom bar opens the settings sheet with the same controls", async ({
  page,
}) => {
  await page.goto("/");
  await page.locator(".bottom-bar [data-overlay-trigger=settings]").click();
  const sheet = page.locator("ui-drawer[data-settings-drawer] ui-drawer-content");
  await expect(sheet).toBeVisible();
  // The sheet slides up from the bottom edge: wait until it sits on it. Acting while it is still
  // moving can make Playwright scroll its content into view, which the sheet reads as a drag and
  // closes (the one 30 s timeout this test used to show under load).
  await expect
    .poll(() => sheet.evaluate((element) => element.getBoundingClientRect().bottom - innerHeight))
    .toBeLessThanOrEqual(0.5);
  await expect(sheet.getByRole("heading", { level: 3 })).toHaveText([
    "Appearance",
    "Grid",
    "Navigation",
  ]);
  await sheet.locator("ui-segmented-control-item[value=large]").click();
  await expect(page.locator("html")).toHaveAttribute("data-grid-scale", "large");
  await sheet.getByRole("slider", { name: "Spacing" }).fill("0");
  await expect(page.locator("html")).toHaveAttribute("data-grid-gap", "0");
  await sheet.getByRole("button", { name: "Close", exact: true }).click();
  await expect(sheet).toBeHidden();
  // Large with no gap on a phone: photos touch.
  const gap = await page
    .locator(".tl-grid")
    .first()
    .evaluate((grid) => getComputedStyle(grid).rowGap);
  expect(gap).toBe("0px");
});

test("phones keep the bottom bar: no rail, no sidebar row, [ does nothing", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.locator(".rail")).toBeHidden();
  await page.keyboard.press("[");
  await expect(page.locator("html")).toHaveAttribute("data-rail", "full");
  await page.locator(".bottom-bar [data-overlay-trigger=settings]").click();
  const sheet = page.locator("ui-drawer[data-settings-drawer] ui-drawer-content");
  await expect(sheet).toBeVisible();
  await expect(sheet.getByText("Sidebar")).toHaveCount(0);
});

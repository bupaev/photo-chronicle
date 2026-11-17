import { expect, test } from "./fixtures/test.ts";
import { collectProblems, pageTypes, paletteShortcut } from "./helpers";

test("no page type logs errors or fails a request", async ({ page }) => {
  const problems = collectProblems(page);
  for (const type of pageTypes()) {
    await page.goto(type.path);
    await page.waitForLoadState("networkidle");
    expect(problems, `${type.name} (${type.path})`).toEqual([]);
  }
});

test("opening the palette and moving between pages logs nothing", async ({ page }) => {
  const problems = collectProblems(page);
  await page.goto("/");
  await page.keyboard.press(await paletteShortcut(page));
  await expect(page.locator("ui-dialog[data-palette] ui-dialog-content")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.locator('a[href="/albums/"]:visible').first().click();
  await page.waitForLoadState("networkidle");
  expect(problems).toEqual([]);
});

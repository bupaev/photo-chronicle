import { expect, test } from "./fixtures/test.ts";
import type { Page } from "@playwright/test";
import { PHOTO_COUNT, TIMELINE_INITIAL } from "./fixtures/content.ts";
import { grid } from "./helpers";

test("the timeline renders and loads every photo while scrolling", async ({ page }) => {
  const total = PHOTO_COUNT;

  await page.goto("/");
  const items = grid.items(page);
  // The build embeds only the newest photos; the rest arrive progressively, by year.
  await expect(items.first()).toBeVisible();
  const initial = await items.count();
  expect(initial).toBeGreaterThanOrEqual(TIMELINE_INITIAL);
  expect(initial).toBeLessThan(total);
  await expect(page.locator(".tl-heading").first()).toBeVisible();
  await expect(page.locator(".tl-item img").first()).toHaveJSProperty("complete", true);

  await expect
    .poll(
      async () => {
        await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
        return items.count();
      },
      { timeout: 30_000, intervals: [200] },
    )
    .toBe(total);

  const ids = await items.evaluateAll((nodes) =>
    nodes.map((node) => node.getAttribute("data-id")),
  );
  expect(new Set(ids).size).toBe(total);
});

test.describe("when a year file cannot be loaded", () => {
  const YEAR_FILES = "**/data/timeline/*.json";

  async function scrollToEnd(page: Page): Promise<void> {
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  }

  test("a status with a Retry button appears, and Retry loads the rest", async ({ page }) => {
    await page.route(YEAR_FILES, (route) => route.abort());
    await page.goto("/");
    const items = grid.items(page);
    await expect(items.first()).toBeVisible();
    const initial = await items.count();

    await scrollToEnd(page);
    const status = page.getByRole("alert").filter({ hasText: "Could not load more photos" });
    await expect(status).toBeVisible();
    const retry = status.getByRole("button", { name: "Retry" });
    await expect(retry).toBeVisible();
    expect(await items.count()).toBe(initial);

    // The connection is back: Retry fetches the years and the status goes away.
    await page.unroute(YEAR_FILES);
    await retry.click();
    await expect(status).toHaveCount(0);
    await expect.poll(() => items.count(), { timeout: 30_000 }).toBeGreaterThan(initial);
    await expect(page.getByRole("button", { name: "Retry" })).toHaveCount(0);
  });

  test("a file that decodes to nothing is an error, not an end of the timeline", async ({
    page,
  }) => {
    await page.route(YEAR_FILES, (route) =>
      route.fulfill({ status: 200, contentType: "application/json", body: '[["not","a","photo"]]' }),
    );
    await page.goto("/");
    await expect(grid.items(page).first()).toBeVisible();
    await scrollToEnd(page);
    await expect(page.getByRole("button", { name: "Retry" })).toBeVisible();
  });
});

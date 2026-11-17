import { expect, test } from "@playwright/test";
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

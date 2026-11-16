import { expect, test } from "@playwright/test";
import { photoCount } from "./helpers";

test("the timeline renders and loads every photo while scrolling", async ({
  page,
  request,
}) => {
  const total = await photoCount(request);
  expect(total).toBeGreaterThan(60);

  await page.goto("/");
  const items = page.locator(".tl-item");
  const initial = await items.count();
  // The build embeds only the newest photos; the rest arrive progressively.
  expect(initial).toBeGreaterThan(0);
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

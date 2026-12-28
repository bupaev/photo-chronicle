import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures/test.ts";
import { grid } from "./helpers";

const MIDDLE = { x: 187, y: 400 };

/** Two fingers above and below the middle of the screen, moved by hand through DevTools. */
async function twoFingers(page: Page, x = MIDDLE.x) {
  const session = await page.context().newCDPSession(page);
  const send = (type: "touchStart" | "touchMove" | "touchEnd", distance?: number) =>
    session.send("Input.dispatchTouchEvent", {
      type,
      touchPoints:
        distance === undefined
          ? []
          : [-1, 1].map((side, id) => ({ x, y: MIDDLE.y + (side * distance) / 2, id })),
    });
  let last = 0;
  return {
    down: async (distance: number) => {
      last = distance;
      await send("touchStart", distance);
    },
    move: async (distance: number) => {
      const from = last;
      for (let step = 1; step <= 10; step++) {
        await send("touchMove", from + ((distance - from) * step) / 10);
      }
      last = distance;
    },
    up: () => send("touchEnd"),
  };
}

const scaleOf = (page: Page) => page.locator("html");
const zoomOf = (page: Page) =>
  page.locator(".tl-root").evaluate((root) => new DOMMatrix(getComputedStyle(root).transform).a);

test("the grid grows with the fingers, then settles on the next size", async ({ page }) => {
  await page.goto("/");
  await expect(grid.items(page).first()).toBeVisible();
  const touch = await twoFingers(page);
  await touch.down(100);
  await touch.move(130);
  await expect.poll(() => zoomOf(page)).toBeCloseTo(1.3, 2);
  await expect(scaleOf(page)).toHaveAttribute("data-grid-scale", "medium");
  await touch.move(170);
  await expect(scaleOf(page)).toHaveAttribute("data-grid-scale", "large");
  // The page itself neither zooms nor scrolls sideways.
  expect(await page.evaluate(() => [visualViewport?.scale, document.documentElement.scrollWidth])).toEqual([1, 375]);
  await touch.up();
  await expect(page.locator(".tl-root")).not.toHaveClass(/is-pinched/);
  expect(await zoomOf(page)).toBe(1);
  await page.reload();
  await expect(scaleOf(page)).toHaveAttribute("data-grid-scale", "large");
});

test("one pinch goes through all three sizes and back", async ({ page }) => {
  await page.goto("/");
  await expect(grid.items(page).first()).toBeVisible();
  const touch = await twoFingers(page);
  await touch.down(200);
  await touch.move(100);
  await expect(scaleOf(page)).toHaveAttribute("data-grid-scale", "small");
  await touch.move(420);
  await expect(scaleOf(page)).toHaveAttribute("data-grid-scale", "large");
  await touch.move(200);
  await touch.up();
  await expect(scaleOf(page)).toHaveAttribute("data-grid-scale", "medium");
  await expect(page.locator(".tl-root")).not.toHaveClass(/is-pinched/);
});

test("a pinch too small to mean anything leaves the size alone", async ({ page }) => {
  await page.goto("/");
  await expect(grid.items(page).first()).toBeVisible();
  const touch = await twoFingers(page);
  await touch.down(200);
  await touch.move(215);
  await touch.up();
  await expect(page.locator(".tl-root")).not.toHaveClass(/is-pinched/);
  await expect(scaleOf(page)).toHaveAttribute("data-grid-scale", "medium");
});

test("the photo between the fingers stays there through every size", async ({ page }) => {
  await page.goto("/");
  await expect(grid.items(page).first()).toBeVisible();
  const photos = grid.items(page);
  const photo = photos.nth(Math.floor((await photos.count()) / 2));
  // By hand, not scrollIntoView: the fingers come down in the middle of the photo.
  await photo.evaluate(async (item, y) => {
    for (let frame = 0; frame < 10; frame++) {
      const rect = item.getBoundingClientRect();
      window.scrollBy(0, rect.top + rect.height / 2 - y);
      await new Promise(requestAnimationFrame);
    }
  }, MIDDLE.y);
  const x = await photo.evaluate((item) => {
    const rect = item.getBoundingClientRect();
    return rect.left + rect.width / 2;
  });
  const box = async () => {
    const rect = await photo.boundingBox();
    return rect && { top: rect.y, bottom: rect.y + rect.height };
  };
  const touch = await twoFingers(page, x);
  await touch.down(160);
  for (const distance of [280, 160, 90, 280]) {
    await touch.move(distance);
    const now = await box();
    expect(now?.top).toBeLessThanOrEqual(MIDDLE.y + 1);
    expect(now?.bottom).toBeGreaterThanOrEqual(MIDDLE.y - 1);
  }
  await touch.up();
  await expect(page.locator(".tl-root")).not.toHaveClass(/is-pinched/);
  const after = await box();
  expect(after?.top).toBeLessThanOrEqual(MIDDLE.y + 1);
  expect(after?.bottom).toBeGreaterThanOrEqual(MIDDLE.y - 1);
});

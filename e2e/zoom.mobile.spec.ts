import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures/test.ts";
import { newestPhoto } from "./fixtures/content.ts";
import { photoPath } from "./helpers";

const WINDOW = { width: 375, height: 812 };

const photoBox = (page: Page) =>
  page.locator("figure.photo").evaluate((node) => {
    const { left, top, right, bottom, width, height } = node.getBoundingClientRect();
    return { left, top, right, bottom, width, height };
  });

/** Opens a landscape photo and taps it at a place given as fractions of its box. */
async function tapPhoto(page: Page, fx: number, fy: number): Promise<{ x: number; y: number }> {
  await page.goto(photoPath(newestPhoto.id));
  const fit = await photoBox(page);
  expect(fit.width).toBeGreaterThan(fit.height);
  const at = { x: fit.left + fit.width * fx, y: fit.top + fit.height * fy };
  await page.touchscreen.tap(at.x, at.y);
  await expect(page.locator("html")).toHaveAttribute("data-zoomed", "");
  await expect(page.locator(".hires img")).toHaveCount(1);
  await expect(page.locator("figure.photo")).not.toHaveClass(/is-easing/);
  return at;
}

// Chrome on Android reports a larger `innerWidth` / `innerHeight` once content sticks out of the page,
// as the zoomed photo did: the pan limits were wrong and the photo jumped when the large image came.
for (const [fx, fy] of [
  [0.8, 0.6],
  [0.2, 0.4],
] as const) {
  test(`a tap zooms to the tapped place and stays there (${fx}, ${fy})`, async ({ page }) => {
    const at = await tapPhoto(page, fx, fy);
    const box = await photoBox(page);
    expect((at.x - box.left) / box.width).toBeCloseTo(fx, 2);
    expect((at.y - box.top) / box.height).toBeCloseTo(fy, 2);
    // The zoomed photo does not widen the page.
    expect(await page.evaluate(() => [innerWidth, innerHeight])).toEqual([
      WINDOW.width,
      WINDOW.height,
    ]);
  });
}

test("one finger reaches every edge of the zoomed photo", async ({ page }) => {
  await tapPhoto(page, 0.5, 0.5);
  const session = await page.context().newCDPSession(page);
  const touch = (type: "touchStart" | "touchMove" | "touchEnd", x: number, y: number) =>
    session.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: type === "touchEnd" ? [] : [{ x, y, id: 0 }],
    });
  /** Several strokes across the window, more than the photo is wide. */
  const drag = async (from: [number, number], to: [number, number]) => {
    for (let stroke = 0; stroke < 6; stroke++) {
      await touch("touchStart", ...from);
      for (let step = 1; step <= 4; step++) {
        await touch(
          "touchMove",
          from[0] + ((to[0] - from[0]) * step) / 4,
          from[1] + ((to[1] - from[1]) * step) / 4,
        );
      }
      await touch("touchEnd", ...to);
    }
  };

  await drag([340, 700], [30, 100]);
  const end = await photoBox(page);
  expect(end.right).toBeCloseTo(WINDOW.width, 0);
  expect(end.bottom).toBeCloseTo(WINDOW.height, 0);

  await drag([30, 100], [340, 700]);
  const start = await photoBox(page);
  expect(start.left).toBeCloseTo(0, 0);
  expect(start.top).toBeCloseTo(0, 0);
});

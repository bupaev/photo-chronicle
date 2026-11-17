import { expect, test } from "@playwright/test";
import { newestPhoto } from "./fixtures/content.ts";
import { photoPath } from "./helpers";

test("zoom toggles and loads the 4096 variant", async ({ page }) => {
  // The newest photo has a 4096 px source, so the zoom variant exists.
  await page.goto(photoPath(newestPhoto.id));
  const html = page.locator("html");
  const figure = page.locator("figure.photo");
  await expect(figure.locator("img[data-photo-image]")).toHaveJSProperty(
    "complete",
    true,
  );
  await expect(html).not.toHaveAttribute("data-zoomed", "");
  expect(await page.locator(".hires").count()).toBe(0);

  // A click on the photo zooms to 100% of the large variant and loads it.
  await figure.click({ position: { x: 100, y: 80 } });
  await expect(html).toHaveAttribute("data-zoomed", "");
  await expect(page.locator(".hires img")).toHaveCount(1);
  await expect
    .poll(() =>
      page.locator(".hires img").evaluate((img: HTMLImageElement) => img.currentSrc),
    )
    .toMatch(/\.w4096\.[0-9a-f]{8}\.avif$/);
  const transform = await figure.evaluate((node) => node.style.transform);
  expect(transform).toMatch(/scale\((?:[2-9]|\d{2,})\./);
  // The scale is the 4096 variant's pixels over the fitted width (device pixels).
  const { scale, expected } = await figure.evaluate((node: HTMLElement) => {
    const match = /scale\(([\d.]+)\)/.exec(node.style.transform);
    const image = node.querySelector<HTMLImageElement>(".hires img");
    return {
      scale: Number(match?.[1]),
      expected: (image?.naturalWidth ?? 0) / window.devicePixelRatio / node.offsetWidth,
    };
  });
  expect(scale).toBeCloseTo(expected, 2);

  // The photo takes the whole window: the rest of the interface is hidden and one button
  // to leave the zoom is left.
  await expect(page.locator(".filmstrip")).toBeHidden();
  await expect(page.locator(".toolbar")).toBeHidden();
  await expect(page.locator(".zoom-exit")).toBeVisible();
  await expect(page.locator(".zoom-exit")).toHaveAttribute("aria-pressed", "true");

  // Drag pans, but never out of the window.
  const stage = page.locator(".stage");
  const box = (await stage.boundingBox()) ?? { x: 0, y: 0, width: 0, height: 0 };
  await page.mouse.move(box.x + 300, box.y + 300);
  await page.mouse.down();
  await page.mouse.move(box.x + 5000, box.y + 5000, { steps: 10 });
  await page.mouse.up();
  const rect = await figure.evaluate((node) => node.getBoundingClientRect().toJSON());
  expect(rect.left).toBeLessThanOrEqual(1);
  expect(rect.top).toBeLessThanOrEqual(1);
  expect(rect.left).toBeGreaterThanOrEqual(-1);
  expect(rect.top).toBeGreaterThanOrEqual(-1);

  // The close button leaves the zoom and the interface comes back.
  await page.locator(".zoom-exit").click();
  await expect(html).not.toHaveAttribute("data-zoomed", "");
  await expect(page.locator(".toolbar")).toBeVisible();
  await expect(page.locator(".zoom-exit")).toBeHidden();
  await figure.click({ position: { x: 100, y: 80 } });
  await expect(html).toHaveAttribute("data-zoomed", "");

  // Keys: z toggles, + zooms, 0 resets; the first Esc leaves the zoom, the second goes back.
  await page.keyboard.press("z");
  await expect(html).not.toHaveAttribute("data-zoomed", "");
  await page.keyboard.press("+");
  await expect(html).toHaveAttribute("data-zoomed", "");
  await page.keyboard.press("0");
  await expect(html).not.toHaveAttribute("data-zoomed", "");
  await page.locator(".icon-btn.zoom").click();
  await expect(html).toHaveAttribute("data-zoomed", "");
  await page.keyboard.press("Escape");
  await expect(html).not.toHaveAttribute("data-zoomed", "");
  await expect(page).toHaveURL(/\/photo\//);
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL(/\/$/);
});

test("the wheel zooms around the pointer", async ({ page }) => {
  await page.goto(photoPath(newestPhoto.id));
  const figure = page.locator("figure.photo");
  await expect(figure.locator("img[data-photo-image]")).toHaveJSProperty(
    "complete",
    true,
  );
  const box = (await figure.boundingBox()) ?? { x: 0, y: 0, width: 0, height: 0 };
  const point = { x: box.x + box.width * 0.75, y: box.y + box.height * 0.25 };
  await page.mouse.move(point.x, point.y);
  await page.mouse.wheel(0, -400);
  await expect(page.locator("html")).toHaveAttribute("data-zoomed", "");
  // The image point under the pointer did not move (within a pixel or two).
  const after = await figure.evaluate((node) => node.getBoundingClientRect().toJSON());
  const shareX = (point.x - after.left) / after.width;
  const shareY = (point.y - after.top) / after.height;
  expect(shareX).toBeCloseTo(0.75, 1);
  expect(shareY).toBeCloseTo(0.25, 1);
});

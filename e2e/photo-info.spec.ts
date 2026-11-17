import { expect, test } from "./fixtures/test.ts";
import { timelineOrder } from "./fixtures/content.ts";
import { photoPath } from "./helpers";

const id = timelineOrder()[10]?.id ?? "";

test("the close button in the panel closes it like the toggle and returns the focus", async ({
  page,
}) => {
  await page.goto(photoPath(id));
  const html = page.locator("html");
  const toggle = page.locator('[data-preference="infoPanel"]');
  await toggle.click();
  await expect(html).toHaveAttribute("data-info-panel", "open");
  const close = page.getByRole("button", { name: "Hide photo info" });
  await expect(close).toBeVisible();
  await close.click();
  await expect(html).toHaveAttribute("data-info-panel", "closed");
  await expect(page.locator("#info-panel")).toBeHidden();
  await expect(toggle).toBeFocused();
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  // The same preference: it is still closed on the next photo.
  await page.reload();
  await expect(html).toHaveAttribute("data-info-panel", "closed");
});

test("the close button sits in the top right corner level with the title", async ({ page }) => {
  await page.goto(photoPath(id));
  await page.keyboard.press("i");
  const panel = await page.locator("#info-panel").boundingBox();
  const close = await page.locator("[data-info-close]").boundingBox();
  const title = await page.locator("#info-panel .title").boundingBox();
  if (!panel || !close || !title) throw new Error("no boxes");
  expect(panel.x + panel.width - (close.x + close.width)).toBeLessThan(20);
  // Level with the first line of the title (a long title wraps).
  const line = await page
    .locator("#info-panel .title")
    .evaluate((node) => parseFloat(getComputedStyle(node).lineHeight));
  expect(Math.abs(close.y + close.height / 2 - (title.y + line / 2))).toBeLessThan(4);
});

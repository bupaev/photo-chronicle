import { expect, test } from "./fixtures/test.ts";
import { timelineOrder } from "./fixtures/content.ts";
import { photoPath, pressAndArrive, restoreFromCache } from "./helpers";

const id = timelineOrder()[10]?.id ?? "";

test("L cycles normal, dim, off, normal and the choice reaches the next photo", async ({
  page,
}) => {
  await page.goto(photoPath(id));
  const html = page.locator("html");
  await expect(html).toHaveAttribute("data-lights", "normal");
  await page.keyboard.press("l");
  await expect(html).toHaveAttribute("data-lights", "dim");
  await page.keyboard.press("l");
  await expect(html).toHaveAttribute("data-lights", "off");
  // It survives navigation between photos (and is applied before first paint).
  await pressAndArrive(page, "ArrowRight");
  await expect(html).toHaveAttribute("data-lights", "off");
  await page.keyboard.press("l");
  await expect(html).toHaveAttribute("data-lights", "normal");
});

test("dim darkens the page and the interface, hover and focus bring a control back", async ({
  page,
}) => {
  await page.goto(photoPath(id));
  await page.keyboard.press("l");
  const settings = page.locator(".toolbar .settings");
  await expect(settings).toHaveCSS("opacity", "0.2");
  await expect(page.locator(".filmstrip")).toHaveCSS("opacity", "0.2");
  await expect(page.locator("body")).toHaveCSS("background-color", /rgb\((51, 51, 51|4, 6, 9)\)/);
  // The photo itself is untouched.
  await expect(page.locator("figure.photo")).toHaveCSS("opacity", "1");
  await settings.hover();
  await expect(settings).toHaveCSS("opacity", "1");
  await page.mouse.move(700, 400);
  await expect(settings).toHaveCSS("opacity", "0.2");
  // Still clickable: an arrow zone navigates.
  await page.locator("a[rel=next]").click({ position: { x: 10, y: 20 } });
  await expect(page).not.toHaveURL(new RegExp(`/photo/${id}/`));
  await expect(page.locator("html")).toHaveAttribute("data-lights", "dim");
});

test("off is black and invisible; the mouse brings nothing back, the keyboard does", async ({
  page,
}) => {
  await page.goto(photoPath(id));
  await page.keyboard.press("l");
  await page.keyboard.press("l");
  await expect(page.locator("body")).toHaveCSS("background-color", "rgb(0, 0, 0)");
  const settings = page.locator(".toolbar .settings");
  await expect(settings).toHaveCSS("opacity", "0");
  await expect(page.locator(".filmstrip")).toHaveCSS("opacity", "0");
  await expect(page.locator("a[rel=next]")).toHaveCSS("opacity", "0");
  await page.mouse.move(1400, 30);
  await page.mouse.move(1380, 450);
  await expect(settings).toHaveCSS("opacity", "0");
  await expect(page.locator("a[rel=next]")).toHaveCSS("opacity", "0");
  // Still in the tab order: a focused control shows itself.
  await page.locator("[data-back]").focus();
  await page.keyboard.press("Tab");
  await expect(page.locator(":focus-visible")).toHaveCount(1);
  await expect(page.locator(":focus-visible")).toHaveCSS("opacity", "1");
});

test("Esc leaves the zoom, then the lights-out, then goes back", async ({ page }) => {
  await page.goto("/");
  await page.goto(photoPath(id));
  const html = page.locator("html");
  await page.keyboard.press("l");
  await page.keyboard.press("l");
  await expect(html).toHaveAttribute("data-lights", "off");
  // Zoom works in every lights state.
  await page.keyboard.press("z");
  await expect(html).toHaveAttribute("data-zoomed", "");
  await page.keyboard.press("Escape");
  await expect(html).not.toHaveAttribute("data-zoomed", "");
  await expect(html).toHaveAttribute("data-lights", "off");
  await page.keyboard.press("Escape");
  await expect(html).toHaveAttribute("data-lights", "normal");
  await expect(page).toHaveURL(new RegExp(`/photo/${id}/`));
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL(/\/$/);
});

test("other pages ignore the preference", async ({ page }) => {
  await page.goto(photoPath(id));
  await page.keyboard.press("l");
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("data-lights", "dim");
  await expect(page.locator("body")).not.toHaveCSS("background-color", "rgb(51, 51, 51)");
  await expect(page.locator("body")).not.toHaveCSS("background-color", "rgb(4, 6, 9)");
});

test("a page restored from the back/forward cache re-applies the lights", async ({ page }) => {
  await page.goto(photoPath(id));
  await page.evaluate(() => localStorage.setItem("pc:lights", "dim"));
  await restoreFromCache(page);
  await expect(page.locator("html")).toHaveAttribute("data-lights", "dim");
});

test("the shortcuts dialog lists the key", async ({ page }) => {
  await page.goto(photoPath(id));
  await page.keyboard.press("?");
  await expect(page.getByText("Cycle lights: dim, off, on")).toBeVisible();
});

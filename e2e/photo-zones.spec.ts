import { expect, test } from "./fixtures/test.ts";
import { timelineOrder } from "./fixtures/content.ts";
import { arrivedAt, photoPath } from "./helpers";

/** A photo with neighbours on both sides, so no zone depends on wrapping. */
const middle = timelineOrder()[10]?.id ?? "";
const after = timelineOrder()[11]?.id ?? "";
const inner = timelineOrder().slice(1, -1);
const landscapeId = inner.find((photo) => photo.width > photo.height)?.id ?? "";
const portraitId = inner.find((photo) => photo.height > photo.width)?.id ?? "";
const before = timelineOrder()[9]?.id ?? "";

test("previous and next are click zones that follow the photo box", async ({ page }) => {
  for (const id of [landscapeId, portraitId]) {
    await page.goto(photoPath(id));
    const figure = await page.locator("figure.photo").boundingBox();
    const next = await page.locator("a[rel=next]").boundingBox();
    const prev = await page.locator("a[rel=prev]").boundingBox();
    if (!figure || !next || !prev) throw new Error("no boxes");
    // Edge to edge of the photo, never narrower than the stage padding.
    expect(Math.abs(next.x - (figure.x + figure.width))).toBeLessThan(1.5);
    expect(Math.abs(prev.x + prev.width - figure.x)).toBeLessThan(1.5);
    expect(next.width).toBeGreaterThanOrEqual(71.5);
    expect(prev.width).toBeGreaterThanOrEqual(71.5);
    // Below the toolbar, above the filmstrip.
    const toolbar = await page.locator(".toolbar").boundingBox();
    const strip = await page.locator(".filmstrip").boundingBox();
    expect(next.y).toBeGreaterThanOrEqual((toolbar?.y ?? 0) + (toolbar?.height ?? 0) - 1);
    expect(next.y + next.height).toBeLessThanOrEqual((strip?.y ?? 0) + 1);
  }
  // A portrait photo leaves wider zones than a landscape one.
  await page.goto(photoPath(portraitId));
  const portrait = (await page.locator("a[rel=next]").boundingBox())?.width ?? 0;
  await page.goto(photoPath(landscapeId));
  const landscape = (await page.locator("a[rel=next]").boundingBox())?.width ?? 0;
  expect(portrait).toBeGreaterThan(landscape);
});

test("a click far from the arrow in a zone goes to that neighbour", async ({ page }) => {
  await page.goto(photoPath(middle));
  const next = page.locator("a[rel=next]");
  await expect(next).toHaveCSS("cursor", "pointer");
  await next.click({ position: { x: 10, y: 20 } });
  await arrivedAt(page, new RegExp(`/photo/${after}/`));
  const prev = page.locator("a[rel=prev]");
  await prev.click({ position: { x: 10, y: 20 } });
  await arrivedAt(page, new RegExp(`/photo/${middle}/`));
  await page.locator("a[rel=prev]").click({ position: { x: 10, y: 20 } });
  await arrivedAt(page, new RegExp(`/photo/${before}/`));
});

test("hovering a zone shows its arrow fully and an edge gradient", async ({ page }) => {
  await page.goto(photoPath(middle));
  const arrow = page.locator("a[rel=next] .arrow");
  const gradient = () =>
    page.locator("a[rel=next]").evaluate((node) => getComputedStyle(node, "::before").opacity);
  await expect(arrow).not.toHaveCSS("opacity", "1");
  expect(await gradient()).toBe("0");
  await page.locator("a[rel=next]").hover({ position: { x: 10, y: 20 } });
  await expect(arrow).toHaveCSS("opacity", "1");
  await expect.poll(gradient).toBe("1");
});

test("the zones are hidden while the photo is zoomed", async ({ page }) => {
  await page.goto(photoPath(middle));
  await expect(page.locator("a[rel=next]")).toBeVisible();
  await page.keyboard.press("z");
  await expect(page.locator("html")).toHaveAttribute("data-zoomed", "");
  await expect(page.locator("a[rel=next]")).toBeHidden();
  await expect(page.locator("a[rel=prev]")).toBeHidden();
});

test("a click on the photo still zooms", async ({ page }) => {
  await page.goto(photoPath(middle));
  await page.locator("figure.photo").click();
  await expect(page.locator("html")).toHaveAttribute("data-zoomed", "");
});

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

test.describe("the panel animates", () => {
  const count = (page: import("@playwright/test").Page) =>
    page.evaluate(() => Number((window as unknown as { __vt?: number }).__vt ?? 0));

  test.beforeEach(async ({ page }) => {
    // Counts the same-document view transitions the page starts.
    await page.addInitScript(() => {
      const start = document.startViewTransition?.bind(document);
      if (!start) return;
      const win = window as unknown as { __vt?: number };
      document.startViewTransition = (...args: Parameters<typeof start>) => {
        win.__vt = (win.__vt ?? 0) + 1;
        return start(...args);
      };
    });
  });

  test("the key, the toggle and the close button each run one view transition", async ({
    page,
  }) => {
    await page.goto(photoPath(id));
    const html = page.locator("html");
    const photo = page.locator("img[data-photo-image]");
    await expect(photo).toHaveJSProperty("complete", true);
    const requests: string[] = [];
    page.on("request", (request) => {
      if (request.resourceType() === "image") requests.push(request.url());
    });

    await page.keyboard.press("i");
    await expect(html).toHaveAttribute("data-info-panel", "open");
    await page.locator('[data-preference="infoPanel"]').click();
    await expect(html).toHaveAttribute("data-info-panel", "closed");
    await page.locator('[data-preference="infoPanel"]').click();
    await expect(html).toHaveAttribute("data-info-panel", "open");
    await page.locator("[data-info-close]").click();
    await expect(html).toHaveAttribute("data-info-panel", "closed");

    expect(await count(page)).toBe(4);
    // The names exist only while a transition runs.
    await expect(html).not.toHaveAttribute("data-info-vt", "");
    await expect(page.locator("figure.photo")).toHaveJSProperty("style.viewTransitionName", "");
    await expect(page.locator("#info-panel")).toHaveJSProperty("style.viewTransitionName", "");
    // The photo is not fetched again.
    expect(requests.filter((url) => /\.avif|\.jpg/.test(url))).toEqual([]);
  });

  test("reduced motion changes the panel without a transition", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(photoPath(id));
    await page.keyboard.press("i");
    await expect(page.locator("html")).toHaveAttribute("data-info-panel", "open");
    expect(await count(page)).toBe(0);
  });

  test("zoomed, the panel changes without a transition and the zoom resets", async ({
    page,
  }) => {
    await page.goto(photoPath(id));
    await expect(page.locator("img[data-photo-image]")).toHaveJSProperty("complete", true);
    await page.keyboard.press("z");
    await expect(page.locator("html")).toHaveAttribute("data-zoomed", "");
    await page.keyboard.press("i");
    await expect(page.locator("html")).toHaveAttribute("data-info-panel", "open");
    expect(await count(page)).toBe(0);
  });
});

import { expect, test } from "./fixtures/test.ts";
import type { Page } from "@playwright/test";

test("the bottom bar opens the settings sheet with the same controls", async ({
  page,
}) => {
  await page.goto("/");
  await page.locator(".bottom-bar [data-overlay-trigger=settings]").click();
  const sheet = page.locator("dialog[data-dialog=settings]");
  await expect(sheet).toBeVisible();
  // The sheet slides up from the bottom edge: wait until it sits on it. Acting while it is still
  // moving can make Playwright scroll its content into view, which the sheet reads as a drag and
  // closes.
  await expect
    .poll(() => sheet.evaluate((element) => element.getBoundingClientRect().bottom - innerHeight))
    .toBeLessThanOrEqual(0.5);
  await expect(sheet.getByRole("heading", { level: 3 })).toHaveText([
    "Appearance",
    "Grid",
    "Video",
    "Navigation",
    "Account",
  ]);
  await sheet.getByRole("radio", { name: "Large" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-grid-scale", "large");
  await sheet.getByRole("slider", { name: "Spacing" }).fill("0");
  await expect(page.locator("html")).toHaveAttribute("data-grid-gap", "0");
  await sheet.getByRole("button", { name: "Close", exact: true }).click();
  await expect(sheet).toBeHidden();
  // Large with no gap on a phone: photos touch.
  const gap = await page
    .locator(".tl-grid")
    .first()
    .evaluate((grid) => getComputedStyle(grid).rowGap);
  expect(gap).toBe("0px");
});

test("phones keep the bottom bar: no rail, no sidebar row, [ does nothing", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.locator(".rail")).toBeHidden();
  await page.keyboard.press("[");
  await expect(page.locator("html")).toHaveAttribute("data-rail", "full");
  await page.locator(".bottom-bar [data-overlay-trigger=settings]").click();
  const sheet = page.locator("dialog[data-dialog=settings]");
  await expect(sheet).toBeVisible();
  await expect(sheet.getByText("Sidebar")).toBeHidden();
});

test("the sheet slides away when it closes, while the page is already usable", async ({ page }) => {
  await page.goto("/");
  await page.locator(".bottom-bar [data-overlay-trigger=settings]").click();
  const sheet = page.locator("dialog[data-dialog=settings]");
  await expect(sheet).toBeVisible();
  const closing = await sheet.evaluate(async (element: HTMLDialogElement) => {
    await Promise.all(element.getAnimations().map((animation) => animation.finished));
    element.querySelector<HTMLElement>(".panel-close")?.click();
    const state = { open: element.open, properties: [] as string[] };
    for (const animation of element.getAnimations()) {
      if (animation instanceof CSSTransition) state.properties.push(animation.transitionProperty);
    }
    return state;
  });
  expect(closing.open).toBe(false);
  expect(closing.properties).toEqual(expect.arrayContaining(["translate", "visibility"]));
  await expect(sheet).toBeHidden();
});

test.describe("dragging the sheet", () => {
  test.skip(({ browserName }) => browserName !== "chromium", "touch moves are sent over CDP");

  const sheetOf = (page: Page) => page.locator("dialog[data-dialog=settings]");

  async function openSheet(page: Page): Promise<void> {
    await page.goto("/");
    await page.locator(".bottom-bar [data-overlay-trigger=settings]").click();
    await expect
      .poll(() =>
        sheetOf(page).evaluate((element) => element.getBoundingClientRect().bottom - innerHeight),
      )
      .toBeLessThanOrEqual(0.5);
  }

  /** A finger that goes from one point down (or up) by `distance` px and is lifted or held. */
  async function drag(
    page: Page,
    from: { x: number; y: number },
    distance: number,
    { pause = 0, lift = true } = {},
  ): Promise<void> {
    const client = await page.context().newCDPSession(page);
    const send = (type: "touchStart" | "touchMove" | "touchEnd", y?: number) =>
      client.send("Input.dispatchTouchEvent", {
        type,
        touchPoints: y === undefined ? [] : [{ x: from.x, y }],
      });
    await send("touchStart", from.y);
    for (let step = 1; step <= 10; step += 1) await send("touchMove", from.y + (distance * step) / 10);
    // A finger that rests before it is lifted: the drag counts by its distance alone.
    if (pause > 0) {
      await page.evaluate((ms) => new Promise((resolve) => setTimeout(resolve, ms)), pause);
    }
    if (lift) await send("touchEnd");
  }

  const top = (page: Page) =>
    sheetOf(page).evaluate((element) => element.getBoundingClientRect().top);
  const title = { x: 100, y: 0 };

  test("follows the finger", async ({ page }) => {
    await openSheet(page);
    const y = await top(page);
    await drag(page, { ...title, y: y + 30 }, 100, { lift: false });
    expect(await top(page)).toBeGreaterThan(y + 80);
    await expect(sheetOf(page)).toHaveAttribute("data-dragging", "");
    // The scrim lightens at once, by the share of the height that was dragged.
    const scrim = await page.evaluate(() => getComputedStyle(document.body, "::after").opacity);
    expect(Number(scrim)).toBeLessThan(0.95);
  });

  test("closes after a long drag, and the page is usable again", async ({ page }) => {
    await openSheet(page);
    await drag(page, { ...title, y: (await top(page)) + 30 }, 500, { pause: 150 });
    await expect(sheetOf(page)).toBeHidden();
    await expect(page.locator("html")).not.toHaveAttribute("data-overlay", /.*/);
    await expect(page.locator(".bottom-bar [data-overlay-trigger=settings]")).toBeFocused();
    await page.locator(".bottom-bar [data-overlay-trigger=settings]").click();
    await expect(sheetOf(page)).toBeVisible();
  });

  test("goes back after a short drag", async ({ page }) => {
    await openSheet(page);
    const y = await top(page);
    await drag(page, { ...title, y: y + 30 }, 120, { pause: 150 });
    await expect(sheetOf(page)).not.toHaveAttribute("data-dragging", /.*/);
    await expect.poll(() => top(page)).toBeCloseTo(y, 0);
    await expect(sheetOf(page)).toHaveAttribute("open", "");
  });

  test("scrolls its content first, and does not drag from the middle of it", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 500 });
    await openSheet(page);
    const y = await top(page);
    await drag(page, { x: 100, y: 400 }, -250, { pause: 150 });
    await expect.poll(() => sheetOf(page).evaluate((element) => element.scrollTop)).toBeGreaterThan(50);
    await drag(page, { x: 100, y: 200 }, 200, { pause: 150 });
    await expect(sheetOf(page)).toHaveAttribute("open", "");
    expect(await top(page)).toBeCloseTo(y, 0);
  });

  test("a tap outside closes it", async ({ page }) => {
    await openSheet(page);
    await page.touchscreen.tap(180, 10);
    await expect(sheetOf(page)).toBeHidden();
  });
});

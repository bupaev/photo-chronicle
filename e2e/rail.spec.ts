import { expect, test } from "./fixtures/test.ts";
import type { Page } from "@playwright/test";
import { COVER, eventAlbum, story } from "./fixtures/content.ts";
import { albumPath, grid, pressTab, storyPath } from "./helpers";

const rail = (page: Page) => page.locator(".rail");
const toggle = (page: Page) => page.locator(".rail [data-rail-toggle]");

/** Width of the rail, and where the page content starts. */
async function geometry(page: Page): Promise<{ rail: number; content: number }> {
  return page.evaluate(() => ({
    rail: document.querySelector(".rail")?.getBoundingClientRect().width ?? -1,
    content: document.querySelector("main")?.getBoundingClientRect().left ?? -1,
  }));
}

test("the chevron collapses the rail to 56 px of icons, the content follows, and it persists", async ({
  page,
}) => {
  await page.goto("/");
  const html = page.locator("html");
  await expect(html).toHaveAttribute("data-rail", "full");
  await expect(toggle(page)).toHaveAccessibleName("Collapse sidebar");
  await expect.poll(() => geometry(page)).toEqual({ rail: 168, content: 168 });
  const before = await grid.items(page).first().boundingBox();

  await toggle(page).click();
  await expect(html).toHaveAttribute("data-rail", "compact");
  await expect(toggle(page)).toHaveAccessibleName("Expand sidebar");
  await expect.poll(() => geometry(page)).toEqual({ rail: 56, content: 56 });
  const after = await grid.items(page).first().boundingBox();
  expect(after?.width ?? 0).toBeGreaterThan(before?.width ?? 0);

  // Labels are hidden but remain the accessible names; the items are 44 px or more.
  const timeline = rail(page).getByRole("link", { name: "Timeline" });
  await expect(timeline).toBeVisible();
  const label = rail(page).locator(".rail-label").first();
  expect((await label.boundingBox())?.width ?? 99).toBeLessThanOrEqual(1);
  expect((await timeline.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
  expect((await timeline.boundingBox())?.width ?? 0).toBeGreaterThanOrEqual(44);

  // Restored before first paint: the attribute and the width are right right after a reload.
  await page.reload();
  await expect(html).toHaveAttribute("data-rail", "compact");
  await expect.poll(() => geometry(page)).toEqual({ rail: 56, content: 56 });

  await toggle(page).click();
  await expect(html).toHaveAttribute("data-rail", "full");
  await expect.poll(() => geometry(page)).toEqual({ rail: 168, content: 168 });
});

test("the compact rail shows each item's label in a tooltip on hover and on focus", async ({
  page,
}) => {
  await page.addInitScript(() => localStorage.setItem("pc:rail", "compact"));
  await page.goto("/");
  const tooltip = (name: string) =>
    page.locator(".rail-tip:popover-open", { hasText: name });

  await rail(page).getByRole("link", { name: "Map" }).hover();
  await expect(tooltip("Map")).toBeVisible();
  await page.mouse.move(700, 400);
  await expect(tooltip("Map")).toBeHidden();

  // Expanding by key under a resting pointer: the label is visible now, so the tip closes.
  await rail(page).getByRole("link", { name: "Map" }).hover();
  await expect(tooltip("Map")).toBeVisible();
  await page.keyboard.press("[");
  await expect(tooltip("Map")).toBeHidden();
  await page.keyboard.press("[");
  await page.mouse.move(700, 400);

  await rail(page).getByRole("link", { name: "Albums" }).focus();
  await pressTab(page, { back: true });
  await pressTab(page);
  await expect(tooltip("Albums")).toBeVisible();

  await toggle(page).focus();
  await pressTab(page, { back: true });
  await pressTab(page);
  await expect(tooltip("Expand sidebar")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(tooltip("Expand sidebar")).toBeHidden();
});

test("on the full rail the item tooltips stay off", async ({ page }) => {
  await page.goto("/");
  const map = rail(page).getByRole("link", { name: "Map" });
  await map.hover();
  await rail(page).getByRole("button", { name: "Medium" }).hover();
  const open = page.locator(".rail-tip:popover-open");
  await expect(open).toHaveText("Medium");
  // Right after a tip the next one opens at once, so no tip here means the item has none.
  await map.hover();
  await expect(open).toHaveCount(0);
});

test("[ toggles the rail, but not while typing or in a dialog", async ({ page }) => {
  await page.goto("/");
  const html = page.locator("html");
  await page.keyboard.press("[");
  await expect(html).toHaveAttribute("data-rail", "compact");
  await page.keyboard.press("[");
  await expect(html).toHaveAttribute("data-rail", "full");

  await page.keyboard.press("/");
  const palette = page.locator("dialog[data-dialog=palette]");
  await expect(palette).toBeVisible();
  await page.keyboard.type("[");
  await expect(palette.locator("input")).toHaveValue("[");
  await expect(html).toHaveAttribute("data-rail", "full");
});

test("the Sidebar row in the settings and the palette row toggle it", async ({
  page,
}) => {
  await page.goto("/");
  const html = page.locator("html");
  await page.keyboard.press("s");
  const dialog = page.locator("dialog[data-dialog=settings]");
  await expect(dialog).toBeVisible();
  await dialog.getByRole("radio", { name: "Compact" }).click();
  await expect(html).toHaveAttribute("data-rail", "compact");
  await dialog.getByRole("radio", { name: "Full" }).click();
  await expect(html).toHaveAttribute("data-rail", "full");
  await page.keyboard.press("Escape");

  await page.keyboard.press("/");
  const palette = page.locator("dialog[data-dialog=palette]");
  const row = palette.locator('[data-value="setting:rail"]');
  await expect(row).toContainText("Compact sidebar");
  await expect(row.locator(".pal-hint")).toHaveText("[");
  await row.click();
  await expect(html).toHaveAttribute("data-rail", "compact");
  await expect(row).toContainText("Full sidebar");
});

test("at tablet width the full rail stays 80 px and the compact one is 56 px", async ({
  page,
}) => {
  await page.setViewportSize({ width: 820, height: 1100 });
  await page.goto("/");
  await expect.poll(() => geometry(page)).toEqual({ rail: 80, content: 80 });
  await toggle(page).click();
  await expect.poll(() => geometry(page)).toEqual({ rail: 56, content: 56 });
});

test("the story heading and the map controls follow the rail width", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("pc:rail", "compact"));
  await page.goto("/map/");
  const zoom = page.locator(".leaflet-control-zoom");
  await expect.poll(async () => (await zoom.boundingBox())?.x).toBe(56 + 24);
  await page.goto(storyPath(story));
  // The cover spans the window; the heading starts after the rail.
  const heading = await page.locator("h1").first().boundingBox();
  expect(heading?.x ?? 0).toBeGreaterThanOrEqual(56);
  expect(heading?.x ?? 999).toBeLessThan(168);
});

test("the rail's switch flips the look and pressing it again flips it back", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/");
  const html = page.locator("html");
  const toggle = rail(page).getByRole("switch", { name: "Dark theme" });
  await expect(toggle).toHaveAttribute("aria-checked", "true");
  await toggle.click();
  await expect(html).toHaveAttribute("data-color-scheme", "light");
  await expect(html).toHaveAttribute("data-theme-setting", "light");
  await expect(toggle).toHaveAttribute("aria-checked", "false");
  await toggle.click();
  await expect(html).toHaveAttribute("data-color-scheme", "dark");
});

test("the rail's grid size buttons follow the keys 1 to 3", async ({ page }) => {
  await page.goto("/");
  const group = rail(page).getByRole("group", { name: "Grid size" });
  await expect(group.getByRole("button", { name: "Medium" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.keyboard.press("3");
  await expect(group.getByRole("button", { name: "Large" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await group.getByRole("button", { name: "Small" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-grid-scale", "small");
});

test("the rail offers the grid size only where a photo grid is on screen", async ({ page }) => {
  const group = rail(page).getByRole("group", { name: "Grid size" });
  for (const path of ["/", albumPath(eventAlbum), `/tag/${COVER.tag}/`, "/search/"]) {
    await page.goto(path);
    await expect(grid.items(page).first()).toBeVisible();
    await expect(group, path).toBeVisible();
  }
  for (const path of ["/albums/", "/stories/", "/tags/", "/map/", "/login/", storyPath(story)]) {
    await page.goto(path);
    await expect(rail(page).getByRole("switch", { name: "Dark theme" })).toBeVisible();
    await expect(group, path).toHaveCount(0);
  }
  await page.goto("/search/?q=nothingmatchesthis");
  await expect(page.locator("#search-status")).toHaveText(/^No photos match/);
  await expect(group).toBeHidden();
});

test("on a wide window the rail and the content are centred together", async ({ page }) => {
  await page.setViewportSize({ width: 2000, height: 900 });
  const gaps = (selector: string) =>
    page.evaluate((css) => {
      const column = document.querySelector(css)?.getBoundingClientRect();
      const rail = document.querySelector(".rail")?.getBoundingClientRect();
      if (!column || !rail) return null;
      return { left: Math.round(rail.left), right: Math.round(innerWidth - column.right) };
    }, selector);
  for (const [path, selector] of [
    ["/", ".tl-page"],
    ["/albums/", ".list-page"],
  ] as const) {
    await page.goto(path);
    await expect.poll(() => gaps(selector), path).toEqual({ left: 216, right: 216 });
  }
  await toggle(page).click();
  await expect.poll(() => gaps(".list-page")).toEqual({ left: 272, right: 272 });
  // The cover still spans the window.
  await page.goto(storyPath(story));
  const cover = await page.locator(".hero").boundingBox();
  expect(cover).toMatchObject({ x: 0, width: 2000 });
});

test("the rail moves with the content while a wide window is resized", async ({ page }) => {
  await page.setViewportSize({ width: 2000, height: 900 });
  await page.goto("/");
  // Measured inside the resize event itself: a transition on the position would still be on its way.
  // The handle resolves once the listener is there, so the resize cannot come before it.
  const seen = await page.evaluateHandle(() => {
    const edge = (css: string, side: "left" | "right") =>
      Math.round(document.querySelector(css)?.getBoundingClientRect()[side] ?? -1);
    return {
      edges: new Promise<{ rail: number; content: number }>((resolve) => {
        addEventListener(
          "resize",
          () => resolve({ rail: edge(".rail", "right"), content: edge(".tl-page", "left") }),
          { once: true },
        );
      }),
    };
  });
  await page.setViewportSize({ width: 1700, height: 900 });
  expect(await seen.evaluate(({ edges }) => edges)).toEqual({ rail: 234, content: 234 });
});

test("every page starts its content one gutter (24 px) from the rail, at any width", async ({
  page,
}) => {
  const left = (selector: string) =>
    page.evaluate((css) => {
      const rect = document.querySelector(css)?.getBoundingClientRect();
      const edge = document.querySelector(".rail")?.getBoundingClientRect().right ?? 0;
      return rect ? Math.round(rect.left - edge) : null;
    }, selector);
  for (const width of [1280, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    for (const [path, selector] of [
      ["/", ".tl-heading"],
      ["/albums/", ".cards"],
      ["/stories/", ".cards"],
      [storyPath(story), "h1"],
    ] as const) {
      await page.goto(path);
      await expect.poll(() => left(selector), `${path} at ${width}`).toBe(24);
    }
  }
});

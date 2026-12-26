import { expect, test } from "./fixtures/test.ts";
import type { Page } from "@playwright/test";
import { eventAlbum, newestPhoto } from "./fixtures/content.ts";
import { albumPath, grid, photoPath } from "./helpers";

const dialog = (page: Page) =>
  page.locator("dialog[data-dialog=settings]");

async function openSettings(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Settings" }).first().click();
  await expect(dialog(page)).toBeVisible();
}

test("the rail button opens the settings, Esc closes them and focus returns", async ({
  page,
}) => {
  await page.goto("/");
  const opener = page.locator(".rail [data-overlay-trigger=settings]");
  await opener.click();
  await expect(dialog(page)).toBeVisible();
  await expect(dialog(page).getByRole("heading", { level: 2 })).toHaveText("Settings");
  await expect(dialog(page).locator("h3")).toHaveText([
    "Appearance",
    "Grid",
    "Video",
    "Navigation",
    "Account",
  ]);
  // The page behind is inert: nothing in it can take the focus.
  await page.locator("main a").first().evaluate((link: HTMLElement) => link.focus());
  await expect(page.locator("main a").first()).not.toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog(page)).toBeHidden();
  await expect(opener).toBeFocused();
});

test("s opens and closes the settings, and not while typing or over another dialog", async ({
  page,
}) => {
  await page.goto("/");
  await page.keyboard.press("s");
  await expect(dialog(page)).toBeVisible();
  await page.keyboard.press("s");
  await expect(dialog(page)).toBeHidden();

  // Over the palette, in its input, the key is text.
  await page.keyboard.press("/");
  const palette = page.locator("dialog[data-dialog=palette]");
  await expect(palette).toBeVisible();
  await page.keyboard.type("s");
  await expect(palette.locator("input")).toHaveValue("s");
  await expect(dialog(page)).toBeHidden();
});

test("the palette's Settings row opens the panel", async ({ page }) => {
  await page.goto("/");
  await page.keyboard.press("/");
  const palette = page.locator("dialog[data-dialog=palette]");
  const row = palette.locator('ui-command-item[value="setting:open"]');
  await expect(row.locator(".pal-hint")).toHaveText("s");
  await row.click();
  await expect(palette).toBeHidden();
  await expect(dialog(page)).toBeVisible();
});

test("the settings row opens the keyboard shortcuts in its place", async ({ page }) => {
  await page.goto("/");
  await openSettings(page);
  await dialog(page).getByRole("button", { name: "Keyboard shortcuts" }).click();
  await expect(dialog(page)).toBeHidden();
  await expect(page.locator("dialog[data-dialog=shortcuts]")).toBeVisible();
});

test("the photo page has a settings button", async ({ page }) => {
  await page.goto(photoPath(newestPhoto.id));
  const button = page.getByRole("button", { name: "Settings (S)" });
  await button.click();
  await expect(dialog(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog(page)).toBeHidden();
  await expect(button).toBeFocused();
});

test("theme, grid size and grouping apply and persist across a reload", async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/");
  const html = page.locator("html");
  await expect(html).toHaveAttribute("data-grid-scale", "medium");
  await expect(html).toHaveAttribute("data-theme-setting", "system");
  await expect(html).toHaveAttribute("data-date-grouping", "on");

  // The grid size and the light/dark switch are on the rail, not in the dialog.
  await page
    .getByRole("group", { name: "Grid size" })
    .getByRole("button", { name: "Small" })
    .click();
  await expect(html).toHaveAttribute("data-grid-scale", "small");

  const darkSwitch = page.locator(".rail").getByRole("switch", { name: "Dark theme" });
  await expect(darkSwitch).toHaveAttribute("aria-checked", "false");
  await darkSwitch.click();
  await expect(html).toHaveAttribute("data-color-scheme", "dark");
  await expect(html).toHaveAttribute("data-theme-setting", "dark");
  await expect(darkSwitch).toHaveAttribute("aria-checked", "true");

  await openSettings(page);
  await expect(dialog(page).getByText("Grid size")).toBeHidden();
  const grouping = dialog(page).getByRole("switch", { name: /Group by month/ });
  await expect(grouping).toBeChecked();
  await grouping.click();
  await expect(html).toHaveAttribute("data-date-grouping", "off");
  await expect(page.locator(".tl-heading").first()).toBeHidden();

  await page.reload();
  await expect(html).toHaveAttribute("data-grid-scale", "small");
  await expect(html).toHaveAttribute("data-color-scheme", "dark");
  await expect(html).toHaveAttribute("data-date-grouping", "off");
  await openSettings(page);
  await expect(
    dialog(page).getByRole("switch", { name: /Group by month/ }),
  ).not.toBeChecked();

  // System follows the device again and removes the cookie.
  await dialog(page).getByRole("radio", { name: "System" }).click();
  await expect(html).toHaveAttribute("data-theme-setting", "system");
  await expect(html).toHaveAttribute("data-color-scheme", "light");
  expect(
    (await page.context().cookies()).some((cookie) => cookie.name === "color-scheme"),
  ).toBe(false);
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(html).toHaveAttribute("data-color-scheme", "dark");
});

test("a segmented control is one Tab stop and the arrow keys choose at once", async ({ page }) => {
  await page.goto("/");
  await openSettings(page);
  const theme = dialog(page).getByRole("radiogroup", { name: "Theme" });
  const html = page.locator("html");
  await theme.getByRole("radio", { name: "System" }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(theme.getByRole("radio", { name: "Light" })).toBeChecked();
  await expect(html).toHaveAttribute("data-theme-setting", "light");
  await page.keyboard.press("ArrowRight");
  await expect(html).toHaveAttribute("data-theme-setting", "dark");
  await expect(theme.getByRole("radio", { name: "Dark" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(dialog(page).getByRole("slider", { name: "Spacing" })).toBeFocused();
});

/** Expected gap in pixels per slider position for each grid scale on desktop (base x 1, 2, 3). */
const BASES = [0, 2, 4, 8, 12];
const MULTIPLIERS = { small: 1, medium: 2, large: 3 } as const;

test("the spacing slider sets the gap for every grid scale and persists", async ({
  page,
}) => {
  await page.goto("/");
  const html = page.locator("html");
  await expect(html).toHaveAttribute("data-grid-gap", "3");
  await openSettings(page);
  const slider = dialog(page).getByRole("slider", { name: "Spacing" });
  await expect(slider).toHaveAttribute("aria-valuetext", "8 px");

  for (const scale of ["small", "medium", "large"] as const) {
    await page.evaluate((value) => {
      document.documentElement.setAttribute("data-grid-scale", value);
    }, scale);
    for (const [index, base] of BASES.entries()) {
      await slider.focus();
      await slider.fill(String(index));
      await expect(html).toHaveAttribute("data-grid-gap", String(index));
      await expect(slider).toHaveAttribute("aria-valuetext", `${base} px`);
      const gap = await grid.firstGrid(page)
        .evaluate((grid) => getComputedStyle(grid).columnGap);
      expect(gap, `${scale} at position ${index}`).toBe(`${base * MULTIPLIERS[scale]}px`);
    }
  }

  // Keyboard: arrow keys move one position; the choice survives a reload.
  await slider.focus();
  await slider.fill("2");
  await page.keyboard.press("ArrowRight");
  await expect(html).toHaveAttribute("data-grid-gap", "3");
  await page.keyboard.press("Escape");
  await page.reload();
  await expect(html).toHaveAttribute("data-grid-gap", "3");
});

test("the spacing is shared by album and search grids", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(() => localStorage.setItem("pc:grid-gap", "4"));
  await page.goto(albumPath(eventAlbum));
  const gap = await page
    .locator(".tl-grid")
    .first()
    .evaluate((grid) => getComputedStyle(grid).columnGap);
  expect(gap).toBe("24px");
});

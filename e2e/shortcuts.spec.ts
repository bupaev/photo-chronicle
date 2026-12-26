import { expect, test } from "./fixtures/test.ts";
import type { Page } from "@playwright/test";
import { newestPhoto } from "./fixtures/content.ts";
import { paletteShortcut, photoPath } from "./helpers";

const dialog = (page: Page) =>
  page.locator("dialog[data-dialog=shortcuts]");
const headings = (page: Page) => dialog(page).locator(".sc-heading");

test("? opens the shortcuts on the timeline, groups of the page first; Esc closes and returns focus", async ({
  page,
}) => {
  await page.goto("/");
  await expect(dialog(page)).toBeHidden();
  // Focus goes back to the element that was focused when the dialog opened.
  const rail = page.locator(".rail [data-overlay-trigger=settings]");
  await rail.focus();
  await page.keyboard.press("?");
  await expect(dialog(page)).toBeVisible();
  await expect(dialog(page).getByRole("heading", { level: 2 })).toHaveText(
    "Keyboard shortcuts",
  );
  await expect(headings(page)).toHaveText([
    "Timeline and grids",
    "Global",
    "Album and story",
    "Photo",
    "Zoom",
    "Search palette",
    "Map",
  ]);
  // The page behind is inert: nothing in it can take the focus.
  const link = page.locator("main a").first();
  await link.evaluate((element: HTMLElement) => element.focus());
  await expect(link).not.toBeFocused();

  // ? again closes it.
  await page.keyboard.press("?");
  await expect(dialog(page)).toBeHidden();
  await expect(rail).toBeFocused();

  await page.keyboard.press("?");
  await expect(dialog(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog(page)).toBeHidden();
  await expect(rail).toBeFocused();

  // The close button and the backdrop close it too.
  await page.keyboard.press("?");
  await dialog(page).getByRole("button", { name: "Close" }).click();
  await expect(dialog(page)).toBeHidden();
  await page.keyboard.press("?");
  await expect(dialog(page)).toBeVisible();
  await page.mouse.click(5, 5);
  await expect(dialog(page)).toBeHidden();
});

test("? does not interfere with the palette's / or with typing", async ({ page }) => {
  await page.goto("/");
  await page.keyboard.press("/");
  const palette = page.locator("dialog[data-dialog=palette]");
  await expect(palette).toBeVisible();
  await page.keyboard.type("?");
  await expect(palette.locator("input")).toHaveValue("?");
  await expect(dialog(page)).toBeHidden();
});

test("the page takes its keys again right after Esc, also with nothing to give the focus back to", async ({
  page,
}) => {
  await page.goto("/");
  const palette = page.locator("dialog[data-dialog=palette]");
  await page.keyboard.press("/");
  await expect(palette.locator("input")).toBeFocused();
  // One key after the other: the next overlay opens although the first one is still closing.
  await page.keyboard.press("Escape");
  await page.keyboard.press("?");
  await expect(dialog(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog(page)).toBeHidden();
  await page.keyboard.press("/");
  await expect(palette.locator("input")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(palette).toBeHidden();
  await expect(palette.locator("input")).not.toBeFocused();
  await page.keyboard.press("3");
  await expect(page.locator("html")).toHaveAttribute("data-grid-scale", "large");
});

test("a dialog the browser closes without asking is not taken for an open one", async ({ page }) => {
  await page.goto("/");
  await page.keyboard.press("?");
  await expect(dialog(page)).toBeVisible();
  await dialog(page).evaluate((element: HTMLDialogElement) => element.close());
  await expect(page.locator("html")).not.toHaveAttribute("data-overlay", /./);
  await page.keyboard.press("?");
  await expect(dialog(page)).toBeVisible();
});

test("on a photo page the photo groups come first and its keys stand back", async ({
  page,
}) => {
  await page.goto(photoPath(newestPhoto.id));
  await page.keyboard.press("?");
  await expect(dialog(page)).toBeVisible();
  await expect(headings(page).nth(0)).toHaveText("Photo");
  await expect(headings(page).nth(1)).toHaveText("Zoom");
  await expect(headings(page).nth(2)).toHaveText("Global");

  const url = page.url();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("i");
  await page.keyboard.press("z");
  await expect(page.locator("html")).toHaveAttribute("data-info-panel", "closed");
  await expect(page.locator("html")).not.toHaveAttribute("data-zoomed", "");
  expect(page.url()).toBe(url);

  // Esc closes the dialog only: it does not also go back.
  await page.keyboard.press("Escape");
  await expect(dialog(page)).toBeHidden();
  expect(page.url()).toBe(url);
});

test("the photo page button opens the shortcuts", async ({ page }) => {
  await page.goto(photoPath(newestPhoto.id));
  const button = page.getByRole("button", { name: "Keyboard shortcuts (?)" });
  await expect(button).toHaveAttribute("title", "Keyboard shortcuts (?)");
  await button.click();
  await expect(dialog(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog(page)).toBeHidden();
  await expect(button).toBeFocused();
});

test("the palette's Settings row opens the shortcuts", async ({ page }) => {
  await page.goto("/");
  await page.keyboard.press(await paletteShortcut(page));
  const palette = page.locator("dialog[data-dialog=palette]");
  await expect(palette).toBeVisible();
  const row = palette.locator('ui-command-item[value="setting:shortcuts"]');
  await expect(row.locator(".pal-hint")).toHaveText("?");
  await row.click();
  await expect(palette).toBeHidden();
  await expect(dialog(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog(page)).toBeHidden();
});

test("shortcuts work by the physical key on a Russian layout", async ({ page }) => {
  await page.goto(photoPath(newestPhoto.id));
  const html = page.locator("html");
  // The browser reports the letter of the layout in `key` and the physical key in `code`.
  const press = (key: string, code: string) =>
    page.evaluate(
      (init) =>
        document.dispatchEvent(
          new KeyboardEvent("keydown", { ...init, bubbles: true, cancelable: true }),
        ),
      { key, code },
    );
  await expect(html).toHaveAttribute("data-lights", "normal");
  await press("д", "KeyL");
  await expect(html).toHaveAttribute("data-lights", "dim");
  await press("д", "KeyL");
  await expect(html).toHaveAttribute("data-lights", "normal");
  await press("ы", "KeyS");
  await expect(page.locator("dialog[data-dialog=settings]")).toBeVisible();
});

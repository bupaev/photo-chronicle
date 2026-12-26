import { expect, test } from "./fixtures/test.ts";
import type { Page } from "@playwright/test";
import { BERLIN_QUERY } from "./fixtures/content.ts";
import { pressTab } from "./helpers";

const palette = (page: Page) => page.locator("dialog[data-dialog=palette]");
const input = (page: Page) => palette(page).getByRole("combobox");
const options = (page: Page) => palette(page).getByRole("option");
const active = (page: Page) => palette(page).getByRole("option", { selected: true });

async function openPalette(page: Page): Promise<void> {
  await page.goto("/");
  await page.keyboard.press("/");
  await expect(input(page)).toBeFocused();
  await expect(palette(page).locator("[data-palette-message]")).toBeHidden();
}

/** The one active row, which the field points at, is the option at `index`. */
async function expectActive(page: Page, index: number): Promise<void> {
  await expect(active(page)).toHaveCount(1);
  const id = await options(page).nth(index).getAttribute("id");
  await expect(active(page)).toHaveAttribute("id", id ?? "");
  await expect(input(page)).toHaveAttribute("aria-activedescendant", id ?? "");
  await expect(input(page)).toBeFocused();
}

test("the field is a combobox for a listbox of named groups", async ({ page }) => {
  await openPalette(page);
  await expect(input(page)).toHaveAccessibleName("Search photos, places, tags and more");
  await expect(input(page)).toHaveAttribute("aria-expanded", "true");
  const list = palette(page).getByRole("listbox");
  await expect(input(page)).toHaveAttribute(
    "aria-controls",
    (await list.getAttribute("id")) ?? "",
  );
  await expect(list.getByRole("group", { name: "Pages" }).getByRole("option")).toHaveText(
    ["Timeline", "Albums", "Stories", "Tags", "Map", "All photos"],
  );
  // An id with a space could not be pointed at.
  const ids = await options(page).evaluateAll((rows) => rows.map((row) => row.id));
  expect(new Set(ids).size).toBe(ids.length);
  expect(ids.filter((id) => !/^[\w-]+$/.test(id))).toEqual([]);
});

test("the arrows go round, a page stops at the ends, Home and End jump", async ({
  page,
}) => {
  await openPalette(page);
  const last = (await options(page).count()) - 1;
  await expectActive(page, 0);
  await page.keyboard.press("ArrowDown");
  await expectActive(page, 1);
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("ArrowUp");
  await expectActive(page, last);
  await expect(active(page)).toBeInViewport();
  await page.keyboard.press("ArrowDown");
  await expectActive(page, 0);
  await page.keyboard.press("PageDown");
  await expectActive(page, 10);
  await page.keyboard.press("PageUp");
  await expectActive(page, 0);
  await page.keyboard.press("End");
  await expectActive(page, last);
  await page.keyboard.press("Home");
  await expectActive(page, 0);
  await expect(active(page)).toBeInViewport();
});

test("with text, Home and End move the caret first", async ({ page }) => {
  await openPalette(page);
  await page.keyboard.type("a");
  const count = await options(page).count();
  expect(count).toBeGreaterThan(1);
  await input(page).evaluate((field: HTMLInputElement) => field.setSelectionRange(0, 0));
  await page.keyboard.press("End");
  await expectActive(page, 0);
  await input(page).evaluate((field: HTMLInputElement) => field.setSelectionRange(1, 1));
  await page.keyboard.press("End");
  await expectActive(page, count - 1);
});

test("typing starts at the first row, Escape clears the text and then closes", async ({
  page,
}) => {
  await openPalette(page);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.type(BERLIN_QUERY);
  await expectActive(page, 0);
  await page.keyboard.press("Escape");
  await expect(input(page)).toHaveValue("");
  await expect(palette(page)).toBeVisible();
  await expect(options(page).first()).toHaveText("Timeline");
  await expectActive(page, 0);
  await page.keyboard.press("Escape");
  await expect(palette(page)).toBeHidden();
});

test("nothing found leaves nothing to point at, and Enter does nothing", async ({
  page,
}) => {
  await openPalette(page);
  await page.keyboard.type("zzzzqqq");
  await expect(palette(page).getByText("Nothing found").first()).toBeVisible();
  await expect(input(page)).not.toHaveAttribute("aria-activedescendant", /.*/);
  await page.keyboard.press("Enter");
  await expect(palette(page)).toBeVisible();
  await expect(page).toHaveURL(/\/$/);
});

test("Enter follows a link row, and runs a command in place", async ({ page }) => {
  await openPalette(page);
  await page.keyboard.type("dark");
  const dark = palette(page).locator('[data-value="setting:theme:dark"]');
  await expect(dark).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Enter");
  await expect(page.locator("html")).toHaveAttribute("data-color-scheme", "dark");
  await expect(dark).toHaveAttribute("data-current", "");
  await expect(dark).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Escape");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/albums\/$/);
});

test("Enter with Cmd or Ctrl opens the row in a new tab", async ({ page }) => {
  await openPalette(page);
  await page.keyboard.press("ArrowDown");
  const popup = page.context().waitForEvent("page");
  await page.keyboard.press("ControlOrMeta+Enter");
  const tab = await popup;
  await expect(tab).toHaveURL(/\/albums\/$/);
  await expect(palette(page)).toBeVisible();
});

test("the pointer activates the row it moves onto, a resting one does not", async ({
  page,
}) => {
  await openPalette(page);
  await options(page).nth(3).hover();
  await expectActive(page, 3);
  // The keys scroll the list under the resting pointer.
  for (let step = 0; step < 12; step += 1) await page.keyboard.press("ArrowDown");
  await expect(active(page)).toBeInViewport();
  await expectActive(page, 15);
});

test("a press in the list keeps the typing, and Tab does not walk through the rows", async ({
  page,
}) => {
  await openPalette(page);
  await palette(page).locator(".pal-group-label").first().click();
  await expect(input(page)).toBeFocused();
  await pressTab(page);
  await expect(palette(page).getByRole("button", { name: "Close search" })).toBeFocused();
  await pressTab(page);
  expect(
    await page.evaluate(() => document.activeElement?.getAttribute("role") ?? null),
  ).not.toBe("option");
});

test("keys that choose an input method's candidate are left to it", async ({ page }) => {
  await openPalette(page);
  await input(page).evaluate((field) => {
    for (const key of ["ArrowDown", "Enter", "Escape"]) {
      field.dispatchEvent(
        new KeyboardEvent("keydown", {
          key,
          isComposing: true,
          bubbles: true,
          cancelable: true,
        }),
      );
    }
  });
  await expectActive(page, 0);
  await expect(page).toHaveURL(/\/$/);
});

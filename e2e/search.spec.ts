import { expect, test } from "./fixtures/test.ts";
import { BERLIN_MATCHES, BERLIN_QUERY, PHOTO_COUNT, cyrillicAlbum, searchMatches } from "./fixtures/content.ts";
import { arrivedAt, paletteShortcut } from "./helpers";

const results = "#search-results .tl-item";

test("the palette opens with the shortcut and filters; the results page has removable chips", async ({
  page,
}) => {
  await page.goto("/");
  const dialog = page.locator("ui-dialog[data-palette] ui-dialog-content");
  await expect(dialog).toBeHidden();
  await page.keyboard.press(await paletteShortcut(page));
  await expect(dialog).toBeVisible();

  const input = dialog.locator("input");
  await expect(input).toBeFocused();
  const rows = dialog.locator("ui-command-item");
  // The palette lists its data after the first fetch; its "Loading" message goes away with it.
  // Counting before that compares a partial list (pages and settings only) with the result of
  // the filter below, and the two can have the same length.
  await expect(dialog.locator("[data-palette-message]")).toBeHidden();
  await expect(rows.first()).toBeVisible();
  const before = await rows.count();

  await input.fill(BERLIN_QUERY);
  await expect(dialog.locator('ui-command-item[value="see-all"]')).toBeVisible();
  await expect(rows).not.toHaveCount(before);

  // The dialog is centred in the window.
  const box = await dialog.boundingBox();
  const width = page.viewportSize()?.width ?? 0;
  expect(box).not.toBeNull();
  expect(Math.abs((box?.x ?? 0) + (box?.width ?? 0) / 2 - width / 2)).toBeLessThanOrEqual(
    2,
  );
  expect(box?.width ?? 0).toBeLessThanOrEqual(640);

  await dialog.locator('ui-command-item[value="see-all"] a').click();
  await expect(page).toHaveURL(`/search/?q=${BERLIN_QUERY}`);
  await expect(dialog).toBeHidden();

  const chip = page.locator("#search-chips .chip");
  await expect(chip).toHaveCount(1);
  await expect(chip).toContainText(BERLIN_QUERY);
  await expect(page.locator("#search-status")).toContainText("photos found");
  await expect(page.locator(results)).toHaveCount(BERLIN_MATCHES);
  // Results open their photos in the context of the search.
  await expect(page.locator("#search-results .tl-item").first()).toHaveAttribute(
    "href",
    new RegExp(`\\?in=search:q%3D${BERLIN_QUERY}$`),
  );

  await chip.click();
  await expect(page).toHaveURL(/\/search\/$/);
  await expect(page.locator("#search-chips .chip")).toHaveCount(0);
  await expect.poll(() => page.locator(results).count()).toBeGreaterThan(BERLIN_MATCHES);
  expect(PHOTO_COUNT).toBeGreaterThan(BERLIN_MATCHES);
});

test("a photo opened from results steps through the results and Back restores the query", async ({
  page,
}) => {
  await page.goto(`/search/?q=${BERLIN_QUERY}`);
  await expect(page.locator("#search-results .tl-item").first()).toBeVisible();
  const hrefs = await page
    .locator("#search-results .tl-item")
    .evaluateAll((items) => items.map((item) => item.getAttribute("href") ?? ""));
  expect(hrefs).toHaveLength(BERLIN_MATCHES);
  await page.locator("#search-results .tl-item").first().click();
  await expect(page.locator("[data-context-label]")).toHaveText(
    new RegExp(`^Search results · 1 / ${hrefs.length}$`),
  );
  await arrivedAt(page, /\/photo\//);
  await page.keyboard.press("ArrowRight");
  const second = hrefs[1]?.split("?")[0] ?? "";
  await arrivedAt(page, new RegExp(second));
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL(`/search/?q=${BERLIN_QUERY}`);
  await expect(page.locator("#search-chips .chip")).toHaveCount(1);
});

test("clicking inside the open palette keeps the query and the results", async ({ page }) => {
  await page.goto("/");
  const dialog = page.locator("ui-dialog[data-palette] ui-dialog-content");
  await page.keyboard.press(await paletteShortcut(page));
  await expect(dialog).toBeVisible();
  await expect(dialog.locator("[data-palette-message]")).toBeHidden();

  const input = dialog.locator("input");
  await input.fill(BERLIN_QUERY);
  const seeAll = dialog.locator('ui-command-item[value="see-all"]');
  await expect(seeAll).toBeVisible();
  const labels = await dialog.locator("ui-command-item").allInnerTexts();

  // On the input, then on empty space in the panel (its top-left corner is padding).
  await input.click();
  await dialog.click({ position: { x: 3, y: 3 } });

  await expect(dialog).toBeVisible();
  await expect(input).toHaveValue(BERLIN_QUERY);
  await expect(seeAll).toBeVisible();
  expect(await dialog.locator("ui-command-item").allInnerTexts()).toEqual(labels);
});

test("a Cyrillic query finds the photos of the Cyrillic album", async ({ page }) => {
  const word = "вечер";
  await page.goto(`/search/?q=${encodeURIComponent(word)}`);
  await expect(page.locator("#search-chips .chip")).toContainText(word);
  const expected = searchMatches(word);
  expect(expected).toHaveLength(cyrillicAlbum.photoCount);
  await expect(page.locator(results)).toHaveCount(expected.length);
});

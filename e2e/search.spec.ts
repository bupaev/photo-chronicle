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

/**
 * Hand-authored expectations: the ids are written out, not computed from the fixture description,
 * so a mistake in the description's own matcher cannot hide a mistake in the site. Results come
 * in timeline order (newest first; photos with the same capture time by id).
 */
const LITERAL_CASES: readonly { name: string; query: string; ids: string[] }[] = [
  {
    name: "diacritics fold: Müller finds the café album's photos",
    query: "muller",
    ids: ["fx-024", "fx-025", "fx-026", "fx-023", "fx-027", "fx-028"],
  },
  {
    name: "diacritics fold the other way: the query may carry them",
    query: "Café Müller",
    ids: ["fx-024", "fx-025", "fx-026", "fx-023", "fx-027", "fx-028"],
  },
  {
    name: "Cyrillic ё folds to е, case does not matter",
    query: "ЗЕЛЁНЫЙ",
    ids: ["fx-088", "fx-077", "fx-066", "fx-055"],
  },
  { name: "Cyrillic ё folds to е", query: "зеленый", ids: ["fx-088", "fx-077", "fx-066", "fx-055"] },
  {
    name: "Cyrillic title words",
    query: "вечерняя",
    ids: [
      "fx-016", "fx-021", "fx-022", "fx-018", "fx-014",
      "fx-017", "fx-013", "fx-020", "fx-019", "fx-015",
    ],
  },
  {
    name: "umlaut ü finds u",
    query: "gruner",
    ids: ["fx-084", "fx-070", "fx-063", "fx-056", "fx-049"],
  },
  {
    name: "the file name is searchable; its year is not the capture year",
    query: "dsc00091",
    ids: ["20250105-dsc00091"],
  },
  {
    name: "equal capture times order by id, a later second comes first",
    query: "tied",
    ids: ["fx-108", "fx-106", "fx-107"],
  },
  {
    name: "a spot with more photos than a map popup lists",
    query: "plaza",
    ids: [
      "fx-105", "fx-104", "fx-103", "fx-102", "fx-101", "fx-100", "fx-099",
      "fx-098", "fx-097", "fx-096", "fx-095", "fx-094", "fx-093", "fx-092",
    ],
  },
];

for (const { name, query, ids } of LITERAL_CASES) {
  test(`search results, hand-authored: ${name}`, async ({ page }) => {
    await page.goto(`/search/?q=${encodeURIComponent(query)}`);
    await expect(page.locator("#search-status")).toContainText(`${ids.length} photo`);
    const found = await page
      .locator(results)
      .evaluateAll((nodes) => nodes.map((node) => node.getAttribute("data-id")));
    expect(found).toEqual(ids);
  });
}

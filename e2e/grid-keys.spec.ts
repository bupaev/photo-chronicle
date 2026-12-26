import { expect, test } from "./fixtures/test.ts";
import { BERLIN_QUERY, eventAlbum, newestPhoto } from "./fixtures/content.ts";
import { albumPath, grid, photoPath } from "./helpers";

// Each page with a grid starts the grid code itself (`setUpGrid()`), so each is checked.
for (const [name, path] of [
  ["timeline", "/"],
  ["album", albumPath(eventAlbum)],
  ["results", `/search/?q=${BERLIN_QUERY}`],
] as const) {
  test(`the ${name} changes its grid size by key and by Ctrl + wheel`, async ({ page }) => {
    await page.goto(path);
    const html = page.locator("html");
    await expect(grid.items(page).first()).toBeVisible();
    await page.keyboard.press("3");
    await expect(html).toHaveAttribute("data-grid-scale", "large");
    await grid.items(page).first().hover();
    await page.keyboard.down("Control");
    await page.mouse.wheel(0, 300);
    await page.keyboard.up("Control");
    await expect(html).not.toHaveAttribute("data-grid-scale", "large");
  });
}

test("a page without a grid leaves its size keys alone", async ({ page }) => {
  await page.goto(photoPath(newestPhoto.id));
  const html = page.locator("html");
  await page.keyboard.press("3");
  // The info panel's key is handled, so the 3 before it was as well.
  const before = await html.getAttribute("data-info-panel");
  await page.keyboard.press("i");
  await expect(html).not.toHaveAttribute("data-info-panel", before ?? "");
  await expect(html).toHaveAttribute("data-grid-scale", "medium");
});

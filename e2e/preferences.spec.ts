import { expect, test } from "./fixtures/test.ts";
import { eventAlbum } from "./fixtures/content.ts";
import { albumPath } from "./helpers";

/** Every page that renders the photo grid takes the grid keys; the layout decides, not the page. */
function gridPages() {
  return [
    { name: "timeline", path: "/", kind: "grid" },
    { name: "album", path: albumPath(eventAlbum), kind: "album" },
    { name: "search", path: "/search/", kind: "grid" },
  ];
}

test("the keys 1, 2 and 3 choose the grid scale on every grid page", async ({ page }) => {
  for (const { name, path, kind } of gridPages()) {
    await page.goto(path);
    const html = page.locator("html");
    await expect(html, name).toHaveAttribute("data-page", kind);
    await page.keyboard.press("3");
    await expect(html, `${name}: 3`).toHaveAttribute("data-grid-scale", "large");
    await page.keyboard.press("1");
    await expect(html, `${name}: 1`).toHaveAttribute("data-grid-scale", "small");
    await page.keyboard.press("2");
    await expect(html, `${name}: 2`).toHaveAttribute("data-grid-scale", "medium");
  }
});

test("pages that are not grid pages leave the grid keys alone", async ({ page }) => {
  await page.goto("/albums/");
  await expect(page.locator("html")).toHaveAttribute("data-page", "other");
  await page.keyboard.press("3");
  await expect(page.locator("html")).toHaveAttribute("data-grid-scale", "medium");
});

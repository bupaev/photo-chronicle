import { expect, test, type APIRequestContext, type Locator } from "@playwright/test";
import { stubTiles } from "./helpers";

/** The photos in timeline order (newest first), from the search data: `[id, ..., takenAt]`. */
async function timelineOrder(request: APIRequestContext): Promise<string[]> {
  const response = await request.get("/data/search.json");
  const records: unknown = await response.json();
  const rows = Array.isArray(records) ? records : [];
  return rows
    .flatMap((row) =>
      Array.isArray(row) && typeof row[0] === "string" && typeof row[5] === "string"
        ? [{ id: row[0], takenAt: row[5] }]
        : [],
    )
    .sort((a, b) => b.takenAt.localeCompare(a.takenAt))
    .map((row) => row.id);
}

/** Distance in px between the middle of the item and the middle of the window. */
function centreOffset(item: Locator): Promise<number> {
  return item.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    return Math.abs(rect.top + rect.height / 2 - innerHeight / 2);
  });
}

test("a deep link loads the photo's months, centres it, outlines it and cleans the URL", async ({
  page,
  request,
}) => {
  const order = await timelineOrder(request);
  expect(order.length).toBeGreaterThan(90);
  // Well past the 60 photos in the HTML, with plenty of photos below it.
  const id = order[75] ?? "";
  await page.goto(`/?at=${id}`);

  const item = page.locator(`.tl-item[data-id="${id}"]`);
  await expect(item).toHaveClass(/is-found/);
  await expect(page).toHaveURL(/\/$/);

  await expect.poll(() => centreOffset(item)).toBeLessThan(12);
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(1000);

  // The outline goes after about two seconds.
  await expect(item).not.toHaveClass(/is-found/, { timeout: 5000 });

  // A reload does not jump again: the parameter is gone.
  await page.reload();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.locator(".is-found")).toHaveCount(0);
});

test("with grouping off the deep link works too, and reduced motion keeps the outline still", async ({
  page,
  request,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.addInitScript(() => localStorage.setItem("pc:date-grouping", "off"));
  const order = await timelineOrder(request);
  const id = order[70] ?? "";
  await page.goto(`/?at=${id}`);
  const item = page.locator(`.tl-item[data-id="${id}"]`);
  await expect(item).toHaveClass(/is-found/);
  expect(await item.evaluate((element) => getComputedStyle(element).animationName)).toBe(
    "none",
  );
  expect(await item.evaluate((element) => getComputedStyle(element).outlineStyle)).toBe(
    "solid",
  );
  await expect.poll(() => centreOffset(item)).toBeLessThan(12);
});

test("an unknown id is ignored silently and still leaves the URL clean", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/?at=19990101-nothing");
  await expect(page).toHaveURL(/\/$/);
  await expect(page.locator(".tl-item").first()).toBeVisible();
  expect(await page.locator(".is-found").count()).toBe(0);
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  expect(errors).toEqual([]);
});

test("a story caption links to the photo in the timeline and to the map", async ({
  page,
}) => {
  await stubTiles(page);
  await page.goto("/stories/");
  await page.locator('a[href^="/story/"]').first().click();
  const caption = page.locator(".caption").first();
  const time = caption.locator("a").nth(0);
  const place = caption.locator("a").nth(1);
  await expect(time).toHaveAccessibleName(/^Show in timeline: \d\d:\d\d$/);
  await expect(place).toHaveAccessibleName(
    /^Show on map: \d+\.\d{4}° [NS], \d+\.\d{4}° [EW]$/,
  );
  // The separator is plain text between the two links.
  await expect(caption).toContainText(" / ");

  const timelineHref = (await time.getAttribute("href")) ?? "";
  const mapHref = (await place.getAttribute("href")) ?? "";
  const id = /^\/\?at=(.+)$/.exec(timelineHref)?.[1] ?? "";
  expect(id).not.toBe("");
  expect(mapHref).toBe(`/map/?photo=${id}`);

  await time.click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.locator(`.tl-item[data-id="${id}"]`)).toHaveClass(/is-found/);

  await page.goBack();
  await page.locator(".caption").first().locator("a").nth(1).click();
  await expect(page).toHaveURL(new RegExp(`/map/\\?photo=${id}$`));
  await expect(page.locator(".map-marker.is-highlighted")).toBeVisible();
});

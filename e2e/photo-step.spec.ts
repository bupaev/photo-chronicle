import { expect, test } from "./fixtures/test.ts";
import { eventAlbum, photosIn } from "./fixtures/content.ts";
import { arrivedAt, ids } from "./helpers";

const photos = ids(photosIn(eventAlbum.folder));
const path = (index: number) => `/photo/${photos[index]}/?in=album:${eventAlbum.id}`;
const at = (index: number) => new RegExp(`/photo/${photos[index]}/`);

test("a step inside an album shows its title, arrows and filmstrip without waiting for the list", async ({
  page,
}) => {
  await page.goto(path(1));
  const label = page.locator("[data-context-label]");
  await expect(label).toContainText(`2 / ${photos.length}`);

  // From here on the list never arrives: what the next page shows was left for it.
  await page.route("**/data/context/**", () => undefined);
  await page.locator("a[rel=next]").click();
  await arrivedAt(page, at(2));
  await expect(page.locator("html")).not.toHaveAttribute("data-context-pending");
  await expect(label).toContainText(`3 / ${photos.length}`);
  await expect(page.locator("[data-filmstrip]")).toBeVisible();
  await expect(page.locator("a[rel=next]")).toHaveAttribute("href", path(3));

  // And that page can leave it for the one after, still without the list.
  await expect(page.locator("[data-neighbour=next]")).not.toHaveAttribute("hidden");
  await page.locator("a[rel=next]").click();
  await arrivedAt(page, at(3));
  await expect(label).toContainText(`4 / ${photos.length}`);
});

test("a list that changed since the last photo replaces what was left", async ({ page }) => {
  await page.goto(path(1));
  await expect(page.locator("[data-context-label]")).toContainText("2 /");
  await page.route("**/data/context/**", async (route) => {
    const response = await route.fetch();
    const body = (await response.json()) as { title: string; photos: unknown[] };
    await route.fulfill({ json: { ...body, title: "Renamed" } });
  });
  await page.locator("a[rel=next]").click();
  await arrivedAt(page, at(2));
  await expect(page.locator("[data-context-label]")).toContainText("Renamed");
});

import { expect, test } from "./fixtures/test.ts";
import { landscapeId, portraitId } from "./fixtures/content.ts";
import { photoPath } from "./helpers";

test("with the info open the filmstrip starts below the photo and the info follows closely", async ({
  page,
}) => {
  await page.addInitScript(() => localStorage.setItem("pc:info-panel", "open"));
  for (const id of [landscapeId, portraitId]) {
    await page.goto(photoPath(id));
    await expect(page.locator("html")).toHaveAttribute("data-info-panel", "open");
    const photo = await page.locator(".photo").boundingBox();
    const strip = await page.locator(".filmstrip").boundingBox();
    const title = await page.locator(".panel .title").boundingBox();
    if (!photo || !strip || !title) throw new Error("photo page boxes");
    // The photo never reaches into the filmstrip.
    expect(photo.y + photo.height, id).toBeLessThanOrEqual(strip.y + 0.5);
    // A deliberate gap between the filmstrip and the info text, not an empty band.
    const gap = title.y - (strip.y + strip.height);
    expect(gap, id).toBeGreaterThanOrEqual(16);
    expect(gap, id).toBeLessThanOrEqual(24);
  }
});

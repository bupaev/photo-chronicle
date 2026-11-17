import { test } from "./fixtures/test.ts";
import { eventAlbum, photosIn } from "./fixtures/content.ts";
import { arrivedAt, expectFixedStrip, ids, photoPath } from "./helpers";

const albumPhotos = ids(photosIn(eventAlbum.folder));

test("on a phone the strip pages by five and only the outline moves", async ({ page }) => {
  await page.goto(`${photoPath(albumPhotos[0] ?? "")}?in=album:${eventAlbum.id}`);
  await arrivedAt(page, /\?in=album:/);
  await expectFixedStrip(page, albumPhotos.length, 5);
});

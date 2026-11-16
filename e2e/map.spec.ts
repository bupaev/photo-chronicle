import { expect, test } from "@playwright/test";
import { stubTiles } from "./helpers";

test("the map shows markers and a marker opens its photo", async ({ page, request }) => {
  await stubTiles(page);
  await page.goto("/map/");
  const markers = page.locator(".map-marker");
  await expect(markers.first()).toBeVisible();
  expect(await markers.count()).toBeGreaterThan(0);

  // /map/?photo=<id> centres on a photo; its marker is never folded into a cluster.
  const response = await request.get("/data/map.json");
  const records: unknown = await response.json();
  const id =
    Array.isArray(records) && Array.isArray(records[0]) ? String(records[0][0]) : "";
  expect(id).not.toBe("");
  await page.goto(`/map/?photo=${id}`);
  const marker = page.locator(".map-marker.is-highlighted");
  await expect(marker).toBeVisible();
  await marker.click();
  await expect(page).toHaveURL(new RegExp(`/photo/${id}/$`));
});

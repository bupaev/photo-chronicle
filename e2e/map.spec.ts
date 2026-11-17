import { expect, test } from "@playwright/test";
import { CLUSTER_GPS, clusterPhotos, geoPhotos, timelineOrder } from "./fixtures/content.ts";
import { stubTiles } from "./helpers";

test("the map shows markers and a marker opens its photo", async ({ page }) => {
  await stubTiles(page);
  await page.goto("/map/");
  const markers = page.locator(".map-marker");
  await expect(markers.first()).toBeVisible();

  // /map/?photo=<id> centres on a photo; its marker is never folded into a cluster.
  const id = timelineOrder().find((photo) => photo.gps !== undefined)?.id ?? "";
  expect(geoPhotos().map((photo) => photo.id)).toContain(id);
  await page.goto(`/map/?photo=${id}`);
  const marker = page.locator(".map-marker.is-highlighted");
  await expect(marker).toBeVisible();
  await marker.click();
  await expect(page).toHaveURL(new RegExp(`/photo/${id}/$`));
});

test("photos at identical coordinates are reachable one by one", async ({ page }) => {
  await stubTiles(page);
  const cluster = clusterPhotos();
  expect(cluster.every((photo) => photo.gps?.lat === CLUSTER_GPS.lat)).toBe(true);
  const target = cluster[2]?.id ?? "";
  await page.goto(`/map/?photo=${target}`);
  const marker = page.locator(".map-marker.is-highlighted");
  await expect(marker).toBeVisible();
  await marker.click();
  await expect(page).toHaveURL(new RegExp(`/photo/${target}/$`));
});

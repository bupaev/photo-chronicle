import { expect, test } from "@playwright/test";
import {
  CLUSTER_GPS,
  bigClusterPhotos,
  clusterPhotos,
  geoPhotos,
  timelineOrder,
} from "./fixtures/content.ts";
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

test("a cluster that cannot be split lists every photo, a page at a time", async ({ page }) => {
  await stubTiles(page);
  const photos = bigClusterPhotos();
  expect(photos.length).toBeGreaterThan(12);
  await page.goto("/map/");
  const marker = page.locator(".map-marker", { hasText: String(photos.length) });
  await expect(marker).toBeVisible();
  await marker.click();

  const popup = page.locator(".leaflet-popup");
  await expect(popup).toContainText(`${photos.length} photos here`);
  const links = popup.locator(".map-popup-list a");
  await expect(links).toHaveCount(12);
  const more = popup.getByRole("button", { name: /^Show \d+ more$/ });
  await expect(more).toHaveText(`Show ${photos.length - 12} more`);
  await more.click();
  await expect(links).toHaveCount(photos.length);
  await expect(more).toHaveCount(0);
  // Every photo of the spot is there, each linking to its page, and focus moved to the new ones.
  const hrefs = await links.evaluateAll((nodes) =>
    nodes.map((node) => node.getAttribute("href")),
  );
  expect([...hrefs].sort()).toEqual(photos.map((photo) => `/photo/${photo.id}/`).sort());
  await expect(links.nth(12)).toBeFocused();
});

test("only the markers near the viewport exist as elements", async ({ page }) => {
  await stubTiles(page);
  const parisCluster = bigClusterPhotos().length;
  const berlin = geoPhotos().find((photo) => photo.city === "Berlin" && photo.folder === "berlin");
  expect(berlin).toBeDefined();

  // The whole world of photos is in view at first: the far cluster has a marker.
  await page.goto("/map/");
  await expect(page.locator(".map-marker", { hasText: String(parisCluster) })).toBeVisible();

  // Zoomed in on one photo, markers of places far outside the window are not in the page.
  await page.goto(`/map/?photo=${berlin?.id ?? ""}`);
  await expect(page.locator(".map-marker.is-highlighted")).toBeVisible();
  await expect(page.locator(".map-marker", { hasText: String(parisCluster) })).toHaveCount(0);
  const lisbon = geoPhotos().filter((photo) => photo.city === "Lisbon");
  expect(lisbon.length).toBeGreaterThan(0);
  for (const photo of lisbon) {
    await expect(page.locator(`.map-marker img[src*="/${photo.id}."]`)).toHaveCount(0);
  }

  // Zooming out brings them back without a reload.
  await page.mouse.move(700, 450);
  await expect(async () => {
    await page.mouse.wheel(0, 800);
    await expect(page.locator(".map-marker", { hasText: String(parisCluster) })).toBeVisible({
      timeout: 500,
    });
  }).toPass({ timeout: 15_000 });
});

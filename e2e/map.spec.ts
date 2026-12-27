import { expect, test } from "./fixtures/test.ts";
import {
  CLUSTER_GPS,
  bigClusterPhotos,
  clusterPhotos,
  geoPhotos,
  timelineOrder,
} from "./fixtures/content.ts";

test("the map shows markers and a marker opens its photo", async ({ page }) => {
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

test("the map fills the window under the rail, and nothing starts out behind the rail", async ({
  page,
}) => {
  for (const [width, railLeft] of [
    [2000, 216],
    [1280, 0],
  ] as const) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/map/");
    await expect(page.locator(".map-marker").first()).toBeVisible();
    expect(await page.locator(".map").boundingBox()).toEqual({
      x: 0,
      y: 0,
      width,
      height: 900,
    });
    // The rail is where every other page has it, on islands with the live map between them.
    expect((await page.locator(".rail").boundingBox())?.x).toBe(railLeft);
    await expect(page.locator(".rail--islands")).toBeVisible();
    const between = await page.locator(".rail-top").evaluate((top, x) => {
      const y = top.getBoundingClientRect().bottom + 40;
      return document.elementFromPoint(x, y)?.closest(".map") !== null;
    }, railLeft + 84);
    expect(between).toBe(true);
    const lefts = await page
      .locator(".map-marker, .leaflet-control-zoom")
      .evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().left));
    expect(Math.min(...lefts)).toBeGreaterThanOrEqual(railLeft + 168);
  }
  await page.goto("/");
  await expect(page.locator(".rail--islands")).toHaveCount(0);
});

test("a marker under the rail comes out from behind it on keyboard focus", async ({
  page,
}) => {
  await page.goto("/map/");
  const markers = page.locator(".map-marker");
  await expect(markers.first()).toBeVisible();
  const lefts = () =>
    markers.evaluateAll((nodes) =>
      nodes.map((node) => node.getBoundingClientRect().left),
    );
  const leftmost = async () => Math.min(...(await lefts()));

  // Pan with the arrow key (80 px a press) until the leftmost marker is under the 168 px rail.
  await page.locator("#map").focus();
  for (let left = await leftmost(); left >= 120;) {
    await page.keyboard.press("ArrowRight");
    const before = left;
    await expect.poll(async () => (left = await leftmost())).toBe(before - 80);
  }
  const all = await lefts();
  const hidden = markers.nth(all.indexOf(Math.min(...all)));
  await hidden.focus();
  await expect
    .poll(async () => (await hidden.boundingBox())?.x ?? 0)
    .toBeGreaterThanOrEqual(168);
  await expect(hidden).toBeFocused();
});

test("photos at identical coordinates are reachable one by one", async ({ page }) => {
  const cluster = clusterPhotos();
  expect(cluster.every((photo) => photo.gps?.lat === CLUSTER_GPS.lat)).toBe(true);
  const target = cluster[2]?.id ?? "";
  await page.goto(`/map/?photo=${target}`);
  const marker = page.locator(".map-marker.is-highlighted");
  await expect(marker).toBeVisible();
  await marker.click();
  await expect(page).toHaveURL(new RegExp(`/photo/${target}/$`));
});

test("a cluster that cannot be split lists every photo, a page at a time", async ({
  page,
}) => {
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
  const parisCluster = bigClusterPhotos().length;
  const berlin = geoPhotos().find(
    (photo) => photo.city === "Berlin" && photo.folder === "berlin",
  );
  expect(berlin).toBeDefined();

  // The whole world of photos is in view at first: the far cluster has a marker.
  await page.goto("/map/");
  await expect(
    page.locator(".map-marker", { hasText: String(parisCluster) }),
  ).toBeVisible();

  // Zoomed in on one photo, markers of places far outside the window are not in the page.
  await page.goto(`/map/?photo=${berlin?.id ?? ""}`);
  await expect(page.locator(".map-marker.is-highlighted")).toBeVisible();
  await expect(
    page.locator(".map-marker", { hasText: String(parisCluster) }),
  ).toHaveCount(0);
  const lisbon = geoPhotos().filter((photo) => photo.city === "Lisbon");
  expect(lisbon.length).toBeGreaterThan(0);
  for (const photo of lisbon) {
    await expect(page.locator(`.map-marker img[src*="/${photo.id}."]`)).toHaveCount(0);
  }

  // Zooming out brings them back without a reload.
  await page.mouse.move(700, 450);
  await expect(async () => {
    await page.mouse.wheel(0, 800);
    await expect(
      page.locator(".map-marker", { hasText: String(parisCluster) }),
    ).toBeVisible({
      timeout: 500,
    });
  }).toPass({ timeout: 15_000 });
});

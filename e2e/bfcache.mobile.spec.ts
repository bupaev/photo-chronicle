import { expect, test } from "./fixtures/test.ts";
import { eventAlbum, photosIn } from "./fixtures/content.ts";
import { albumPath, grid, ids, restoreFromCache } from "./helpers";

const albumPhotos = ids(photosIn(eventAlbum.folder));

test("a photo swiped out of view is back on the stage when the page is restored", async ({
  page,
}) => {
  await page.goto(albumPath(eventAlbum));
  await grid.items(page).nth(1).click();
  await expect(page).toHaveURL(new RegExp(`/photo/${albumPhotos[1]}/`));
  await expect(page.locator("[data-context-label]")).not.toBeEmpty();
  const figure = page.locator("figure.photo");

  // The swipe ends by following the link; stop it there, as if the page had gone to the cache.
  await page.evaluate(() => {
    document.addEventListener(
      "click",
      (event) => {
        if (event.target instanceof Element && event.target.closest("a[rel=next]")) {
          event.preventDefault();
          event.stopImmediatePropagation();
        }
      },
      true,
    );
  });
  // While the photo is still opening, touches land on the transition's snapshot, not on the page.
  await page.waitForFunction(() => !document.documentElement.matches(":active-view-transition"));
  const session = await page.context().newCDPSession(page);
  const touch = (type: "touchStart" | "touchMove" | "touchEnd", x: number) =>
    session.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: type === "touchEnd" ? [] : [{ x, y: 300, id: 0 }],
    });
  await touch("touchStart", 320);
  for (let step = 1; step <= 6; step++) {
    await touch("touchMove", 320 - (200 * step) / 6);
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(resolve)));
  }
  await touch("touchEnd", 120);
  // Out of view: translated by a full stage width.
  await expect(figure).not.toHaveCSS("translate", "none");

  await restoreFromCache(page);
  await expect(figure).toHaveCSS("translate", "none");
  const inView = await figure.evaluate((node) => {
    const rect = node.getBoundingClientRect();
    return rect.right > 0 && rect.left < innerWidth;
  });
  expect(inView).toBe(true);
});

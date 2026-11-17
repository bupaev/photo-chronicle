import { expect, test } from "./fixtures/test.ts";
import { eventAlbum, photosIn } from "./fixtures/content.ts";
import { albumPath, arrivedAt, grid, ids } from "./helpers";

const albumPhotos = ids(photosIn(eventAlbum.folder));

test("swiping the photo moves through the album; a short swipe springs back", async ({
  page,
}) => {
  await page.goto(albumPath(eventAlbum));
  const ids = albumPhotos;
  await grid.items(page).nth(1).click();
  await expect(page).toHaveURL(new RegExp(`/photo/${ids[1]}/`));
  await expect(page.locator("[data-context-label]")).not.toBeEmpty();

  // The bottom bar has previous, info, copy link and next.
  const bar = page.locator("[data-photo-controls]");
  await expect(bar.locator("a[rel=prev]")).toBeVisible();
  await expect(bar.locator("a[rel=next]")).toBeVisible();

  // Real touch events through the browser's input domain.
  const session = await page.context().newCDPSession(page);
  const touch = (type: "touchStart" | "touchMove" | "touchEnd", x: number, y: number) =>
    session.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: type === "touchEnd" ? [] : [{ x, y, id: 0 }],
    });
  const swipe = async (from: number, to: number) => {
    await touch("touchStart", from, 300);
    const steps = 6;
    for (let step = 1; step <= steps; step++) {
      await touch("touchMove", from + ((to - from) * step) / steps, 300);
      // One frame between the moves, as a finger would.
      await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(resolve)));
    }
    await touch("touchEnd", to, 300);
  };

  // A short swipe springs back.
  await swipe(200, 230);
  // The photo springs back: its computed translate returns to none once the transition ends.
  await expect(page.locator("figure.photo")).toHaveCSS("translate", "none");
  await expect(page).toHaveURL(new RegExp(`/photo/${ids[1]}/`));

  // A long swipe to the left shows the next photo, to the right the previous one.
  await swipe(320, 120);
  await arrivedAt(page, new RegExp(`/photo/${ids[2]}/`));
  // The new page's scripts (and its context) are in place: a swipe before that would be lost.
  await expect(page.locator("[data-context-label]")).not.toBeEmpty();
  await swipe(60, 300);
  await expect(page).toHaveURL(new RegExp(`/photo/${ids[1]}/`));
});

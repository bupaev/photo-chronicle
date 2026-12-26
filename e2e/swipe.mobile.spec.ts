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
  // The new page's scripts are in place (they fill the neighbours last): a swipe before that would be lost.
  await expect(page.locator("[data-neighbour=next]")).not.toHaveAttribute("hidden");
  await swipe(60, 300);
  await expect(page).toHaveURL(new RegExp(`/photo/${ids[1]}/`));
});

test("the neighbour comes in beside the photo during a swipe, where its own page shows it", async ({
  page,
}) => {
  await page.goto(`/photo/${albumPhotos[1]}/?in=album:${eventAlbum.id}`);
  await expect(page.locator("[data-context-label]")).not.toBeEmpty();
  // The album's title does not fit next to the buttons; it must not widen the page.
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
  const previous = page.locator("[data-neighbour=previous]");
  const next = page.locator("[data-neighbour=next]");
  await expect(next).toBeHidden();
  // Warmed: the image is there before the swipe.
  await expect(next.locator("img")).toHaveJSProperty("complete", true);

  const session = await page.context().newCDPSession(page);
  const touch = (type: "touchStart" | "touchMove" | "touchEnd", x: number) =>
    session.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: type === "touchEnd" ? [] : [{ x, y: 300, id: 0 }],
    });
  const box = async (locator: typeof next) =>
    (await locator.boundingBox()) ?? { x: Number.NaN, y: Number.NaN, width: 0, height: 0 };
  const figure = page.locator("figure.photo");

  // Held half way: the next photo follows the finger on the right, nothing of it is on the left.
  await touch("touchStart", 320);
  for (const x of [280, 220, 160]) await touch("touchMove", x);
  await expect(next).toBeVisible();
  // Between the centres, read in one go: the photos are still following the finger.
  const apart = () =>
    page.evaluate(() => {
      const centre = (selector: string): number => {
        const rect = document.querySelector(selector)?.getBoundingClientRect();
        return rect ? rect.left + rect.width / 2 : Number.NaN;
      };
      return Math.round(centre("[data-neighbour=next]") - centre("figure.photo"));
    });
  await expect.poll(apart).toBe(375 + 16);
  await expect.poll(async () => (await box(figure)).x).toBeLessThan(-150);
  const right = await box(next);
  expect(right.x).toBeLessThan(375);
  await expect(next).toHaveCSS("background-image", /\.w400\./);
  const shown = await next
    .locator("img")
    .evaluate((image: HTMLImageElement) => [image.currentSrc, image.naturalWidth > 0]);
  expect(shown[1]).toBe(true);

  // Back across the start: the previous photo comes in on the left.
  for (const x of [280, 360]) await touch("touchMove", x);
  await expect
    .poll(async () => {
      const { x, width } = await box(previous);
      return x + width;
    })
    .toBeGreaterThan(0);
  expect((await box(next)).x).toBeGreaterThanOrEqual(375);

  // Released near the start: everything springs back and the neighbours are gone.
  await touch("touchMove", 325);
  await touch("touchEnd", 325);
  await expect(next).toBeHidden();
  await expect(figure).toHaveCSS("translate", "none");

  // Released far: the next page shows the same image in the same place.
  const path = new RegExp(`/photo/${albumPhotos[2]}/`);
  await touch("touchStart", 320);
  for (const x of [250, 180, 110]) await touch("touchMove", x);
  await touch("touchEnd", 110);
  await arrivedAt(page, path);
  const after = await box(figure);
  expect(after.width).toBeCloseTo(right.width, 0);
  expect(after.y).toBeCloseTo(right.y, 0);
  await expect
    .poll(() =>
      page.locator("img[data-photo-image]").evaluate((image: HTMLImageElement) => image.currentSrc),
    )
    .toBe(shown[0]);
});

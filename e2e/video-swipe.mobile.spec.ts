import { expect, test } from "./fixtures/test.ts";
import { publicClip } from "./fixtures/content.ts";
import { arrivedAt, photoPath } from "./helpers";

test("a video page has no zoom but still swipes to the next photo", async ({ page }) => {
  await page.goto(photoPath(publicClip.id));
  await expect(page.locator("[data-zoom-toggle]")).toHaveCount(0);
  await expect(page.locator("[data-photo-controls] a[rel=next]")).toBeVisible();

  const session = await page.context().newCDPSession(page);
  const touch = (type: "touchStart" | "touchMove" | "touchEnd", x: number, y: number) =>
    session.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: type === "touchEnd" ? [] : [{ x, y, id: 0 }],
    });
  const swipe = async (from: number, to: number, y: number) => {
    await touch("touchStart", from, y);
    for (let step = 1; step <= 6; step++) {
      await touch("touchMove", from + ((to - from) * step) / 6, y);
      await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(resolve)));
    }
    await touch("touchEnd", to, y);
  };

  // On the poster, away from the Play button's centre.
  const box = await page.locator("figure.photo").boundingBox();
  const y = (box?.y ?? 0) + 30;
  await swipe(320, 40, y);
  await arrivedAt(page, /\/photo\/(?!20240202-pub)/);
});

import { expect, test } from "@playwright/test";
import { photoId } from "./helpers";

test("swiping the photo moves through the album; a short swipe springs back", async ({
  page,
}) => {
  await page.goto("/albums/");
  await page.locator('a[href^="/album/"]').first().click();
  const hrefs = await page
    .locator(".tl-item")
    .evaluateAll((items) => items.map((item) => item.getAttribute("href") ?? ""));
  const ids = hrefs.map(photoId);
  await page.locator(".tl-item").nth(1).click();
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
      await page.waitForTimeout(16);
    }
    await touch("touchEnd", to, 300);
  };

  // A short swipe springs back.
  await swipe(200, 230);
  await page.waitForTimeout(400);
  await expect(page).toHaveURL(new RegExp(`/photo/${ids[1]}/`));
  await expect(page.locator("figure.photo")).toHaveJSProperty("style.translate", "");

  // A long swipe to the left shows the next photo, to the right the previous one.
  await swipe(320, 120);
  await expect(page).toHaveURL(new RegExp(`/photo/${ids[2]}/`));
  await swipe(60, 300);
  await expect(page).toHaveURL(new RegExp(`/photo/${ids[1]}/`));
});

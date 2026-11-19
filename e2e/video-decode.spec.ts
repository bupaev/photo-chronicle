import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures/test.ts";
import { publicClip } from "./fixtures/content.ts";
import { leaveToCache, photoPath, restoreFromCache } from "./helpers";
import { canDecodeH264, clipInfo } from "./video-player-env.ts";

/**
 * The real-decode smoke test of the player: the file is really played, the playhead moves and a
 * seek lands. It needs a browser with H.264: the `chrome` project (branded Chrome, `pnpm
 * test:e2e:decode`) and the WebKit project. Playwright's bundled Chromium cannot decode H.264, so
 * there these tests skip themselves, with that reason; the player's DOM and calls are tested in
 * `video-player.spec.ts` in every browser.
 */

const clip = clipInfo(publicClip);

test.beforeEach(async ({ page }) => {
  await page.goto(photoPath(publicClip.id));
  test.skip(!(await canDecodeH264(page)), "this browser cannot decode H.264 (Playwright's bundled Chromium)");
});

const player = (page: Page) => ({
  play: page.getByRole("button", { name: `Play video, ${clip.duration}` }),
  video: page.locator("video[data-photo-video]"),
});

/** The clip is two seconds long: loop it so that a spec is not racing the end. */
async function loop(page: Page): Promise<void> {
  await player(page).video.evaluate((video: HTMLVideoElement) => {
    video.loop = true;
  });
}

test("Play really plays: the playhead advances", async ({ page }) => {
  const { play, video } = player(page);
  await play.click();
  await loop(page);
  await expect(video).toBeVisible();
  await expect(video).toHaveJSProperty("paused", false);
  await expect.poll(() => video.evaluate((element: HTMLVideoElement) => element.currentTime)).toBeGreaterThan(0.3);
  expect(await video.evaluate((element: HTMLVideoElement) => element.videoWidth)).toBe(clip.width);
});

test("a seek succeeds", async ({ page }) => {
  const { play, video } = player(page);
  await play.click();
  await expect(video).toHaveJSProperty("readyState", 4);
  const landed = await video.evaluate(
    (element: HTMLVideoElement) =>
      new Promise<number>((resolve) => {
        element.pause();
        element.addEventListener("seeked", () => resolve(element.currentTime), { once: true });
        element.currentTime = 1;
      }),
  );
  expect(landed).toBeGreaterThan(0.9);
  expect(landed).toBeLessThan(1.1);
});

test("Space pauses and resumes while focus is on the page", async ({ page }) => {
  const { play, video } = player(page);
  await play.click();
  await loop(page);
  await expect(video).toHaveJSProperty("paused", false);
  await page.keyboard.press("Space");
  await expect(video).toHaveJSProperty("paused", true);
  await page.keyboard.press("Space");
  await expect(video).toHaveJSProperty("paused", false);
});

test("a keyboard user lands in the player, whose own keys then apply", async ({ page }) => {
  const { play, video } = player(page);
  await play.focus();
  await page.keyboard.press("Enter");
  await expect(video).toBeVisible();
  await expect(video).toBeFocused();
  // Inside the player the arrows seek; they do not leave the page.
  await page.keyboard.press("ArrowRight");
  await expect(page).toHaveURL(new RegExp(`/photo/${publicClip.id}/`));
});

test("leaving pauses, and a restore keeps the playhead without playing again", async ({ page }) => {
  const { play, video } = player(page);
  await play.click();
  await loop(page);
  await expect.poll(() => video.evaluate((element: HTMLVideoElement) => element.currentTime)).toBeGreaterThan(0.2);
  await leaveToCache(page);
  await expect(video).toHaveJSProperty("paused", true);
  const playhead = await video.evaluate((element: HTMLVideoElement) => element.currentTime);
  await restoreFromCache(page);
  await expect(video).toHaveJSProperty("paused", true);
  expect(await video.evaluate((element: HTMLVideoElement) => element.currentTime)).toBe(playhead);
});

test("autoplay plays muted", async ({ page }) => {
  await page.evaluate(() => localStorage.setItem("pc:video-autoplay", "on"));
  await page.reload();
  const { video } = player(page);
  await expect(video).toHaveJSProperty("paused", false);
  await expect(video).toHaveJSProperty("muted", true);
});

import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures/test.ts";
import { publicClip, timelineOrder } from "./fixtures/content.ts";
import { leaveToCache, photoPath, pressAndArrive, restoreFromCache } from "./helpers";
import { clipInfo, playbackCalls, spyOnPlayback } from "./video-player-env.ts";

/**
 * The player of a video's photo page (docs/video-plan.md, "UI"). Most of it is tested through the
 * DOM and a spy on `play()`, which works in any browser; what needs real decoding (the playhead
 * moves, Space pauses) skips itself where the browser cannot play H.264 (Playwright's bundled
 * Chromium): `video-decode.spec.ts` runs in branded Chrome and in WebKit.
 */

const clip = clipInfo(publicClip);
const clipPage = photoPath(publicClip.id);

const player = (page: Page) => ({
  figure: page.locator("figure.photo"),
  play: page.getByRole("button", { name: `Play video, ${clip.duration}` }),
  video: page.locator("video[data-photo-video]"),
});

test.beforeEach(async ({ page }) => {
  await spyOnPlayback(page);
});

test("the poster has a labelled Play button and the video has no source yet", async ({ page }) => {
  await page.goto(clipPage);
  const { figure, play, video } = player(page);
  await expect(play).toBeVisible();
  await expect(figure.locator("picture img")).toBeVisible();
  await expect(video).toBeHidden();
  await expect(video).not.toHaveAttribute("src", /.+/);
  await expect(video).toHaveAttribute("preload", "none");
  await expect(video).toHaveAttribute("controls", "");
  await expect(video).toHaveAttribute("playsinline", "");
});

test("not one request for the file before Play, neither on the page nor on its neighbours", async ({
  page,
}) => {
  const files: string[] = [];
  page.on("request", (request) => {
    if (/\.mp4(\?|$)/.test(request.url())) files.push(request.url());
  });
  const order = timelineOrder();
  const at = order.findIndex((photo) => photo.id === publicClip.id);
  // The clip's page, and the page of a photo whose neighbour (warmed) is the clip.
  for (const id of [publicClip.id, order[at - 1]?.id ?? order[at + 1]?.id ?? ""]) {
    await page.goto(photoPath(id));
    await expect(page.locator("img[data-photo-image]")).toHaveJSProperty("complete", true);
    await page.waitForLoadState("networkidle");
  }
  expect(files).toEqual([]);
});

test("clicking Play attaches the file and starts playback", async ({ page }) => {
  const request = page.waitForRequest((candidate) => candidate.url().endsWith(clip.url));
  await page.goto(clipPage);
  const { play, video } = player(page);
  await play.click();
  await request;
  await expect(video).toHaveAttribute("src", clip.url);
  expect((await playbackCalls(page)).play).toBe(1);
  // A pointer user goes back to the page's keys: the focus is not left on a hidden button.
  await expect(page.locator("body")).toBeFocused();
});

test("Space starts playback when focus is outside every control", async ({ page }) => {
  await page.goto(clipPage);
  const { video } = player(page);
  await expect(page.locator("body")).toBeFocused();
  await page.keyboard.press("Space");
  await expect(video).toHaveAttribute("src", clip.url);
  expect((await playbackCalls(page)).play).toBe(1);
});

test("Space on a focused button keeps its native meaning", async ({ page }) => {
  await page.goto(clipPage);
  // The info button toggles the panel on Space; the shortcut must not also start the video.
  const info = page.getByRole("button", { name: "Photo info" });
  await info.focus();
  await page.keyboard.press("Space");
  await expect(page.locator("html")).toHaveAttribute("data-info-panel", "open");
  expect((await playbackCalls(page)).play).toBe(0);
});

test("the arrows still change the photo while focus is outside the player", async ({ page }) => {
  await page.goto(clipPage);
  await pressAndArrive(page, "ArrowRight");
  await expect(page).not.toHaveURL(new RegExp(`/photo/${publicClip.id}/`));
});

test("L still dims the lights", async ({ page }) => {
  await page.goto(clipPage);
  await page.keyboard.press("l");
  await expect(page.locator("html")).toHaveAttribute("data-lights", "dim");
});

test("zoom is off: no button, no key, no click", async ({ page }) => {
  await page.goto(clipPage);
  const { figure } = player(page);
  await expect(page.locator("[data-zoom-toggle]")).toHaveCount(0);
  await expect(page.locator(".stage")).not.toHaveAttribute("data-zoomable", /.*/);
  await page.keyboard.press("z");
  await page.keyboard.press("+");
  // A click on the poster outside the button does nothing either.
  await figure.click({ position: { x: 20, y: 20 } });
  await expect(page.locator("html")).not.toHaveAttribute("data-zoomed", "");
  expect(await page.locator(".hires").count()).toBe(0);
});

test("the info panel shows the duration, the resolution, the sound and the camera", async ({ page }) => {
  await page.goto(clipPage);
  await page.keyboard.press("i");
  const panel = page.locator("#info-panel");
  const fact = (name: string) => panel.locator(".fact", { has: page.locator("dt", { hasText: new RegExp(`^${name}$`) }) });
  await expect(fact("Duration").locator("dd")).toHaveText(clip.duration);
  await expect(fact("Size").locator("dd")).toHaveText(`${clip.width} × ${clip.height}`);
  await expect(fact("Audio").locator("dd")).toHaveText(clip.hasAudio ? "Yes" : "No sound");
  // The clip carries no camera, lens or exposure: those rows are not there (a photo-only field is hidden when absent).
  for (const name of ["Camera", "Lens", "Exposure"]) {
    await expect(panel.locator("dt", { hasText: new RegExp(`^${name}$`) })).toHaveCount(0);
  }
});

test.describe("autoplay", () => {
  test("is off by default", async ({ page }) => {
    await page.goto(clipPage);
    await expect(page.locator("html")).toHaveAttribute("data-video-autoplay", "off");
    expect((await playbackCalls(page)).play).toBe(0);
    await expect(player(page).video).not.toHaveAttribute("src", /.+/);
  });

  test("on: the page asks to play muted and inline", async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("pc:video-autoplay", "on"));
    await page.goto(clipPage);
    const { video } = player(page);
    await expect(video).toHaveAttribute("src", clip.url);
    await expect.poll(async () => (await playbackCalls(page)).play).toBe(1);
    await expect(video).toHaveJSProperty("muted", true);
    await expect(video).toHaveAttribute("playsinline", "");
  });

  test("refused by the browser: the Play button stays", async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem("pc:video-autoplay", "on");
      HTMLMediaElement.prototype.play = () =>
        Promise.reject(new DOMException("blocked", "NotAllowedError"));
    });
    await page.goto(clipPage);
    const { figure, play, video } = player(page);
    await expect(play).toBeVisible();
    await expect(video).toBeHidden();
    await expect(figure).not.toHaveAttribute("data-video-active", "");
  });

  test("an unmute choice is kept for the session and applied on the next gesture", async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("pc:video-autoplay", "on"));
    await page.goto(clipPage);
    const { video } = player(page);
    await expect(video).toHaveJSProperty("muted", true);
    // The visitor turns the sound on with the player's own control.
    await video.evaluate((element: HTMLVideoElement) => {
      element.muted = false;
    });
    await expect
      .poll(() => page.evaluate(() => sessionStorage.getItem("pc:video-sound")))
      .toBe("unmuted");
    // The next photo's autoplay starts muted, and the first gesture there unmutes it.
    await page.goto(clipPage);
    await expect(video).toHaveJSProperty("muted", true);
    await page.keyboard.press("Shift");
    await expect(video).toHaveJSProperty("muted", false);
  });

  test("the settings panel has the row and it persists", async ({ page }) => {
    await page.goto(clipPage);
    await page.keyboard.press("s");
    const row = page.getByRole("dialog").getByRole("switch", { name: /Play videos automatically/ });
    await expect(row).not.toBeChecked();
    await row.click();
    await expect(page.locator("html")).toHaveAttribute("data-video-autoplay", "on");
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-video-autoplay", "on");
  });
});

test("leaving the page pauses, and coming back from the cache does not play again", async ({ page }) => {
  await page.goto(clipPage);
  const { play } = player(page);
  await play.click();
  const before = await playbackCalls(page);
  await leaveToCache(page);
  await expect.poll(async () => (await playbackCalls(page)).pause).toBeGreaterThan(before.pause);
  const paused = await playbackCalls(page);
  await restoreFromCache(page);
  expect(await playbackCalls(page)).toEqual(paused);
});

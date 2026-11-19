import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { chronicleIndexSchema } from "../src/lib/schema.ts";
import { E2E_ENV } from "./env.ts";
import type { FixturePhoto } from "./fixtures/content.ts";

/**
 * Handles of the player specs: what the pipeline made of a fixture clip (the duration, the
 * rendition's size and name), the `play()` spy, and whether the browser can decode H.264.
 */

type ClipInfo = {
  /** URL path of the rendition. */
  url: string;
  /** The label of the Play button, `0:02` etc. */
  duration: string;
  width: number;
  height: number;
  hasAudio: boolean;
};

/** `m:ss` written out here on purpose: the expected value must not come from the code under test. */
function mmss(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

export function clipInfo(clip: FixturePhoto): ClipInfo {
  const index = chronicleIndexSchema.parse(
    JSON.parse(readFileSync(join(E2E_ENV.CHRONICLE_OUT_DIR, "index.json"), "utf8")),
  );
  const record = index.photos.find((photo) => photo.id === clip.id);
  if (record?.kind !== "video") throw new Error(`the e2e index has no video ${clip.id}`);
  const source = record.video.sources[0];
  if (source === undefined) throw new Error(`video ${clip.id} has no rendition`);
  return {
    url: `/media/${source.path}`,
    duration: mmss(Math.max(1, Math.round(record.video.duration))),
    width: source.width,
    height: source.height,
    hasAudio: record.video.hasAudio,
  };
}

/**
 * Counts the calls of `play()` and `pause()` on every media element (they still run), so a spec can
 * tell that playback was asked for in a browser that cannot decode the file. Read with `calls`.
 */
export async function spyOnPlayback(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const counts = { play: 0, pause: 0 };
    Object.defineProperty(window, "__playback", { value: counts });
    const play = HTMLMediaElement.prototype.play;
    const pause = HTMLMediaElement.prototype.pause;
    HTMLMediaElement.prototype.play = function (): Promise<void> {
      counts.play += 1;
      return play.call(this);
    };
    HTMLMediaElement.prototype.pause = function (): void {
      counts.pause += 1;
      pause.call(this);
    };
  });
}

export function playbackCalls(page: Page): Promise<{ play: number; pause: number }> {
  return page.evaluate(() => {
    const counts: unknown = Reflect.get(window, "__playback");
    if (typeof counts !== "object" || counts === null) return { play: -1, pause: -1 };
    return { play: Number(Reflect.get(counts, "play")), pause: Number(Reflect.get(counts, "pause")) };
  });
}

/** Whether this browser plays H.264 (Playwright's bundled Chromium does not; branded Chrome and WebKit do). */
export async function canDecodeH264(page: Page): Promise<boolean> {
  return page.evaluate(
    () => document.createElement("video").canPlayType('video/mp4; codecs="avc1.42E01E"') !== "",
  );
}

/** Branded Chrome is installed here (the `chrome` project needs it). `CHRONICLE_E2E_CHROME=0` says it is not. */
export function chromeInstalled(): boolean {
  if (process.env["CHRONICLE_E2E_CHROME"] === "0") return false;
  const candidates = [
    "/Applications/Google Chrome.app",
    "/opt/google/chrome/chrome",
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  ];
  return candidates.some((path) => existsSync(path));
}

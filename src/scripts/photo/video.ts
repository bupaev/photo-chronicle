import {
  parseSoundChoice,
  startsMuted,
  unmutesOnGesture,
  type SoundChoice,
} from "@/lib/photo/video-sound";
import { SOUND_KEY } from "@/lib/storage-keys";
import { getPreference } from "@/scripts/preferences";

/**
 * The player of a video's photo page. The poster stays until playback is wanted: only then does the
 * `<video>` get its `src` (it has `preload="none"` and none before, so not one byte of the file is
 * fetched earlier) and `play()` is called, directly in the click or key handler so that it counts as
 * a user gesture. The autoplay preference does the same on load, muted; if the browser refuses, the
 * Play button simply stays.
 *
 * Marker: `data-video-active` on the figure while the player is shown instead of the poster.
 * This module is its only writer.
 */

export type VideoPlayer = {
  readonly stage: HTMLElement;
  readonly figure: HTMLElement;
  /** Play, or pause; the first call starts playback. */
  toggle(): void;
  /** Focus is in the player (its native controls), which keeps its own keys. */
  hasFocus(): boolean;
};

function readChoice(): SoundChoice {
  try {
    return parseSoundChoice(sessionStorage.getItem(SOUND_KEY));
  } catch {
    return undefined;
  }
}

function writeChoice(choice: Exclude<SoundChoice, undefined>): void {
  try {
    sessionStorage.setItem(SOUND_KEY, choice);
  } catch {
    // Blocked storage: the choice lasts for this page only.
  }
}

export function setUpVideo(signal: AbortSignal): VideoPlayer | null {
  const figure = document.querySelector<HTMLElement>("figure.photo[data-video-src]");
  const video =
    figure?.querySelector<HTMLVideoElement>("video[data-photo-video]") ?? null;
  const source = figure?.dataset["videoSrc"];
  if (!figure || !video || !source) return null;
  const stage = figure.closest<HTMLElement>(".stage");
  if (!stage) return null;
  const button = figure.querySelector<HTMLButtonElement>("button[data-video-play]");

  /** The muted state this module set last, to tell the visitor's own change from ours. */
  let expectedMuted = video.muted;
  let unmuteOnGesture = false;

  function setMuted(muted: boolean): void {
    expectedMuted = muted;
    if (video) video.muted = muted;
  }

  function show(): void {
    figure?.setAttribute("data-video-active", "");
    if (video) video.hidden = false;
  }

  /** Back to the poster and the Play button (a refused autoplay, a file the browser cannot play). */
  function hide(): void {
    figure?.removeAttribute("data-video-active");
    if (video) video.hidden = true;
  }

  function armUnmute(): void {
    unmuteOnGesture = true;
    const apply = (): void => {
      document.removeEventListener("pointerdown", apply, true);
      document.removeEventListener("keydown", apply, true);
      if (!unmuteOnGesture) return;
      unmuteOnGesture = false;
      setMuted(false);
    };
    document.addEventListener("pointerdown", apply, { capture: true, signal });
    document.addEventListener("keydown", apply, { capture: true, signal });
  }

  /** Attaches the file on first use and plays. Must be called inside the gesture for a manual start. */
  function start(autoplay: boolean): void {
    if (!video) return;
    const choice = readChoice();
    if (!video.hasAttribute("src")) video.src = source ?? "";
    setMuted(startsMuted(autoplay, choice));
    if (unmutesOnGesture(autoplay, choice)) armUnmute();
    show();
    video.play().catch((error: unknown) => {
      // A pause or a new load interrupting the request is not a refusal.
      if (error instanceof DOMException && error.name === "AbortError") return;
      hide();
    });
  }

  button?.addEventListener("click", (event) => {
    start(false);
    // A keyboard user keeps their place in the player; a pointer user goes back to the page's keys.
    if (event.detail === 0) video.focus({ preventScroll: true });
    else button.blur();
  });

  // The file cannot be played (no H.264 here, a network error): offer the poster again.
  video.addEventListener("error", hide);

  video.addEventListener("volumechange", () => {
    if (video.muted === expectedMuted) return;
    expectedMuted = video.muted;
    unmuteOnGesture = false;
    writeChoice(video.muted ? "muted" : "unmuted");
  });

  // Leaving the page (also into the back/forward cache) stops the sound. Coming back keeps the
  // playhead and never starts again by itself.
  window.addEventListener("pagehide", () => video.pause(), { signal });
  signal.addEventListener("abort", () => video.pause(), { once: true });

  if (getPreference("videoAutoplay") === "on") start(true);

  return {
    stage,
    figure,
    toggle() {
      if (!video.hasAttribute("src") || !figure.hasAttribute("data-video-active")) {
        start(false);
        return;
      }
      if (video.paused) void video.play().catch(() => undefined);
      else video.pause();
    },
    hasFocus: () => document.activeElement === video,
  };
}

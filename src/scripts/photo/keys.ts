import { nextLights } from "@/lib/photo/lights";
import { onShortcut } from "@/scripts/hotkeys";
import { getPreference, setPreference } from "@/scripts/preferences";
import type { VideoPlayer } from "@/scripts/photo/video";
import { KEY_STEP, PAN_STEP, type ZoomController } from "@/scripts/photo/zoom";

/**
 * The photo page's keys, registered with the hotkey dispatcher (which keys they are is in the
 * shortcut registry): previous and next photo, Esc (leave the zoom, then the dim mode, then go
 * back), the info panel, `L` to dim the lights, Space to play or pause a video
 * and, where the page can zoom, the zoom keys and panning with the arrows while zoomed.
 */

/** What an arrow key (by its registry name) does to a zoomed photo. */
const PAN: Readonly<Record<string, readonly [number, number]>> = {
  left: [PAN_STEP, 0],
  right: [-PAN_STEP, 0],
  up: [0, PAN_STEP],
  down: [0, -PAN_STEP],
};

/** Follows the previous / next link, if the photo has one in this direction. */
function go(direction: "prev" | "next"): void {
  // Until the context is known the neighbours are the timeline's, which may be wrong.
  if (document.documentElement.hasAttribute("data-context-pending")) return;
  document
    .querySelector<HTMLAnchorElement>(`a[rel="${direction}"]:not([hidden])`)
    ?.click();
}

/** Focus is on something that has a meaning for Space of its own (a button, a link, a field, the player). */
function onNativeControl(): boolean {
  const active = document.activeElement;
  return (
    active instanceof HTMLElement &&
    active.matches(
      "button, a[href], input, select, textarea, summary, video, audio, [contenteditable], [role=button], [role=switch]",
    )
  );
}

export function setUpKeys(
  zoom: ZoomController | null,
  player: VideoPlayer | null,
  signal: AbortSignal,
): void {
  const zoomed = (): boolean => zoom?.zoomed() ?? false;
  // Inside the player the arrows seek, as the native controls do.
  const stepping = (): boolean => !zoomed() && !(player?.hasFocus() ?? false);

  onShortcut("previous", () => go("prev"), { when: stepping, signal });
  onShortcut("next", () => go("next"), { when: stepping, signal });
  if (player) onShortcut("play", () => player.toggle(), { when: () => !onNativeControl(), signal });
  onShortcut("lights", () => setPreference("lights", nextLights(getPreference("lights"))), {
    signal,
  });
  onShortcut("leave", () => {
    // The first Esc leaves the zoom, the next one the dim mode, the next one goes back.
    if (zoom && zoomed()) zoom.reset();
    else if (getPreference("lights") !== "normal") setPreference("lights", "normal");
    else document.querySelector<HTMLAnchorElement>("[data-back]")?.click();
  }, { signal });
  onShortcut(
    "info",
    () => setPreference("infoPanel", getPreference("infoPanel") === "open" ? "closed" : "open"),
    { signal },
  );

  if (!zoom) return;
  onShortcut(
    "zoom-pan",
    (_event, match) => {
      const [dx, dy] = PAN[match.key] ?? [0, 0];
      zoom.panBy(dx, dy);
    },
    { when: zoomed, signal },
  );
  onShortcut("zoom-toggle", () => zoom.toggle(), { signal });
  onShortcut("zoom-in", () => zoom.zoomBy(KEY_STEP), { signal });
  onShortcut("zoom-out", () => zoom.zoomBy(1 / KEY_STEP), { signal });
  onShortcut("zoom-fit", () => zoom.reset(), { signal });
}

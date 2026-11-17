import { nextLights } from "@/lib/photo/lights";
import { onShortcut } from "@/scripts/hotkeys";
import { getPreference, setPreference } from "@/scripts/preferences";
import { KEY_STEP, PAN_STEP, type ZoomController } from "@/scripts/photo/zoom";

/**
 * The photo page's keys, registered with the hotkey dispatcher (which keys they are is in the
 * shortcut registry): previous and next photo, Esc (leave the zoom, then the lights-out, then go
 * back), the info panel, `L` for the lights,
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

export function setUpKeys(zoom: ZoomController | null): void {
  const zoomed = (): boolean => zoom?.zoomed() ?? false;
  const stepping = (): boolean => !zoomed();

  onShortcut("previous", () => go("prev"), { when: stepping });
  onShortcut("next", () => go("next"), { when: stepping });
  onShortcut("lights", () =>
    setPreference("lights", nextLights(getPreference("lights"))),
  );
  onShortcut("leave", () => {
    // The first Esc leaves the zoom, the next one the lights-out, the next one goes back.
    if (zoom && zoomed()) zoom.reset();
    else if (getPreference("lights") !== "normal") setPreference("lights", "normal");
    else document.querySelector<HTMLAnchorElement>("[data-back]")?.click();
  });
  onShortcut("info", () =>
    setPreference("infoPanel", getPreference("infoPanel") === "open" ? "closed" : "open"),
  );

  if (!zoom) return;
  onShortcut(
    "zoom-pan",
    (_event, match) => {
      const [dx, dy] = PAN[match.key] ?? [0, 0];
      zoom.panBy(dx, dy);
    },
    { when: zoomed },
  );
  onShortcut("zoom-toggle", () => zoom.toggle());
  onShortcut("zoom-in", () => zoom.zoomBy(KEY_STEP));
  onShortcut("zoom-out", () => zoom.zoomBy(1 / KEY_STEP));
  onShortcut("zoom-fit", () => zoom.reset());
}

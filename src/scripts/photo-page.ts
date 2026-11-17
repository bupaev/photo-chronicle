import { en } from "@/i18n/en";
import { extendTrail, parseTrail, stepsBack, type Trail } from "@/lib/photo/trail";
import { applyContext } from "@/scripts/photo/context";
import { setUpGestures } from "@/scripts/photo/gestures";
import { setUpPhotoSizes } from "@/scripts/photo/sizes";
import { bindPreferenceControls } from "@/scripts/preferences/bind";
import { setUpKeys } from "@/scripts/photo/keys";
import { createZoom } from "@/scripts/photo/zoom";
import { setUpWarming } from "@/scripts/photo/warm";

/**
 * Photo page behaviour: navigation in the context the photo was opened from, Back that keeps the
 * scroll position of that page, copy link, keyboard shortcuts and warming the neighbouring
 * photos. The page works without any of it: Back, the arrows and the filmstrip are plain links.
 */

const STATUS_MS = 2500;

const TRAIL_KEY = "pc:photo-trail";

function readTrail(): Trail | null {
  try {
    return parseTrail(JSON.parse(sessionStorage.getItem(TRAIL_KEY) ?? "null"));
  } catch {
    return null;
  }
}

/**
 * The trail of this photo page: restored from its history entry when the visitor comes back to
 * it, otherwise built from the referrer and the previous page's trail. Remembered in the
 * entry's state and in `sessionStorage` (for the next page).
 */
function currentTrail(): Trail | null {
  const state: unknown = history.state;
  const stored =
    typeof state === "object" && state !== null && "pcTrail" in state
      ? parseTrail(state.pcTrail)
      : null;
  const trail =
    stored ?? extendTrail(document.referrer, location.href, readTrail(), location.origin);
  if (trail === null) return null;
  try {
    history.replaceState(
      { ...(typeof state === "object" ? state : null), pcTrail: trail },
      "",
    );
    sessionStorage.setItem(TRAIL_KEY, JSON.stringify(trail));
  } catch {
    // Storage or history state can be blocked; Back then falls back to the link.
  }
  return trail;
}

/**
 * Back goes through history when the visitor came from the page it leads to (the timeline, the
 * album, the story or the very results page), however many photos they stepped through since:
 * that restores the scroll position of the list. The target is read at click time because the
 * context may have changed it.
 */
function setUpBack(): void {
  const back = document.querySelector<HTMLAnchorElement>("[data-back]");
  if (!back) return;
  const trail = currentTrail();
  back.addEventListener("click", (event) => {
    if (event.defaultPrevented || event.button !== 0) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const steps = stepsBack(trail, back.href, location.origin);
    if (steps === 0) return;
    event.preventDefault();
    history.go(-steps);
  });
}

function setUpCopy(): void {
  const button = document.querySelector<HTMLButtonElement>("[data-copy-link]");
  const status = document.querySelector<HTMLElement>("[data-copy-status]");
  if (!button || !status) return;
  const url = button.dataset["copyLink"] ?? location.href;
  let timer: number | undefined;

  function announce(message: string): void {
    if (!status) return;
    window.clearTimeout(timer);
    status.textContent = message;
    timer = window.setTimeout(() => {
      status.textContent = "";
    }, STATUS_MS);
  }

  button.addEventListener("click", () => {
    navigator.clipboard.writeText(url).then(
      () => announce(en.photo.linkCopied),
      () => announce(en.photo.copyFailed),
    );
  });
}

setUpBack();
setUpCopy();
const zoom = createZoom();
if (zoom) setUpGestures(zoom);
setUpKeys(zoom);
setUpWarming();
setUpPhotoSizes();
bindPreferenceControls();
void applyContext();

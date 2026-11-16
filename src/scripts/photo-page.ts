import { en } from "@/i18n/en";
import { referrerIsTarget } from "@/lib/photo/context";
import { applyContext } from "@/scripts/photo/context";
import { setUpGestures } from "@/scripts/photo/gestures";
import {
  createZoom,
  KEY_STEP,
  PAN_STEP,
  type ZoomController,
} from "@/scripts/photo/zoom";
import { setUpWarming } from "@/scripts/photo/warm";
import { getPreference, setPreference } from "@/scripts/preferences";

/**
 * Photo page behaviour: navigation in the context the photo was opened from, Back that keeps the
 * scroll position of that page, copy link, keyboard shortcuts and warming the neighbouring
 * photos. The page works without any of it: Back, the arrows and the filmstrip are plain links.
 */

const STATUS_MS = 2500;

/**
 * Back goes through history when the visitor came straight from the page it leads to (the
 * timeline, the album, the story or the very results page), which keeps its scroll position. The
 * target is read at click time because the context may have changed it.
 */
function setUpBack(): void {
  const back = document.querySelector<HTMLAnchorElement>("[data-back]");
  if (!back) return;
  back.addEventListener("click", (event) => {
    if (event.defaultPrevented || event.button !== 0) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    if (!referrerIsTarget(document.referrer, back.href, location.origin)) return;
    event.preventDefault();
    history.back();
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

function isEditable(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || target.closest("input, textarea, select") !== null;
}

/** Follows the previous / next link, if the photo has one in this direction. */
function go(direction: "prev" | "next"): void {
  document
    .querySelector<HTMLAnchorElement>(`a[rel="${direction}"]:not([hidden])`)
    ?.click();
}

function setUpKeyboard(zoom: ZoomController | null): void {
  document.addEventListener("keydown", (event) => {
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
    // Shift only belongs to "+"; other shifted keys are not ours.
    if (event.shiftKey && event.key !== "+") return;
    if (isEditable(event.target)) return;
    // The search palette is modal and has its own keys.
    if (document.documentElement.hasAttribute("data-palette-open")) return;
    // Until the context is known the neighbours are the timeline's, which may be wrong.
    const pending = document.documentElement.hasAttribute("data-context-pending");
    const zoomed = zoom?.zoomed() ?? false;
    switch (event.key) {
      case "ArrowLeft":
        if (zoom && zoomed) zoom.panBy(PAN_STEP, 0);
        else if (!pending) go("prev");
        break;
      case "ArrowRight":
        if (zoom && zoomed) zoom.panBy(-PAN_STEP, 0);
        else if (!pending) go("next");
        break;
      case "ArrowUp":
      case "ArrowDown":
        // Pans while zoomed; otherwise the page scrolls as usual.
        if (!zoom || !zoomed) return;
        zoom.panBy(0, event.key === "ArrowUp" ? PAN_STEP : -PAN_STEP);
        break;
      case "Escape":
        // The first Esc leaves the zoom, the next one goes back.
        if (zoom && zoomed) zoom.reset();
        else document.querySelector<HTMLAnchorElement>("[data-back]")?.click();
        break;
      case "z":
        if (!zoom) return;
        zoom.toggle();
        break;
      case "+":
      case "=":
        if (!zoom) return;
        zoom.zoomBy(KEY_STEP);
        break;
      case "-":
        if (!zoom) return;
        zoom.zoomBy(1 / KEY_STEP);
        break;
      case "0":
        if (!zoom) return;
        zoom.reset();
        break;
      case "i":
        setPreference(
          "infoPanel",
          getPreference("infoPanel") === "open" ? "closed" : "open",
        );
        break;
      default:
        return;
    }
    event.preventDefault();
  });
}

setUpBack();
setUpCopy();
const zoom = createZoom();
if (zoom) setUpGestures(zoom);
setUpKeyboard(zoom);
setUpWarming();
void applyContext();

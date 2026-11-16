import { en } from "@/i18n/en";
import { photoSizes } from "@/lib/photo/sizes";
import { getPreference, setPreference } from "@/scripts/preferences";

/**
 * Photo page behaviour: Back that keeps the timeline scroll position, copy link, keyboard
 * shortcuts and warming the neighbouring photos. The page works without any of it: Back, the
 * arrows and the filmstrip are plain links.
 */

const STATUS_MS = 2500;

/** Back goes through history when the visitor came straight from the timeline. */
function setUpBack(): void {
  const back = document.querySelector<HTMLAnchorElement>("[data-back]");
  if (!back) return;
  const cameFromTimeline = ((): boolean => {
    try {
      const referrer = new URL(document.referrer);
      return referrer.origin === location.origin && referrer.pathname === "/";
    } catch {
      return false;
    }
  })();
  if (!cameFromTimeline) return;
  back.addEventListener("click", (event) => {
    if (event.defaultPrevented || event.button !== 0) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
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

function setUpKeyboard(): void {
  document.addEventListener("keydown", (event) => {
    if (
      event.defaultPrevented ||
      event.ctrlKey ||
      event.metaKey ||
      event.altKey ||
      event.shiftKey
    ) {
      return;
    }
    if (isEditable(event.target)) return;
    // The search palette is modal and has its own keys.
    if (document.documentElement.hasAttribute("data-palette-open")) return;
    switch (event.key) {
      case "ArrowLeft":
        document.querySelector<HTMLAnchorElement>('a[rel="prev"]')?.click();
        break;
      case "ArrowRight":
        document.querySelector<HTMLAnchorElement>('a[rel="next"]')?.click();
        break;
      case "Escape":
        document.querySelector<HTMLAnchorElement>("[data-back]")?.click();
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

type Warm = { srcset: string; width: number; height: number };

function isWarm(value: unknown): value is Warm {
  return (
    typeof value === "object" &&
    value !== null &&
    "srcset" in value &&
    typeof value.srcset === "string" &&
    "width" in value &&
    typeof value.width === "number" &&
    "height" in value &&
    typeof value.height === "number"
  );
}

/** Kept so that the requests are not abandoned with the images. */
const warmed: HTMLImageElement[] = [];

/**
 * After the main image has loaded, fetches the previous and next photos in idle time. They use
 * the sizes the next page will start with (panel closed), so the browser cache is hit.
 */
function setUpWarming(): void {
  const figure = document.querySelector<HTMLElement>("[data-warm]");
  const image = document.querySelector<HTMLImageElement>("img[data-photo-image]");
  if (!figure || !image) return;
  let list: unknown;
  try {
    list = JSON.parse(figure.dataset["warm"] ?? "[]");
  } catch {
    return;
  }
  if (!Array.isArray(list)) return;
  const neighbours = list.filter(isWarm);
  if (neighbours.length === 0) return;

  function warm(): void {
    for (const neighbour of neighbours) {
      const preload = new Image();
      preload.decoding = "async";
      preload.sizes = photoSizes(neighbour.width / neighbour.height, false);
      preload.srcset = neighbour.srcset;
      warmed.push(preload);
    }
  }

  function whenIdle(): void {
    // Safari has no requestIdleCallback.
    const idle: Window["requestIdleCallback"] | undefined = window.requestIdleCallback;
    if (idle) idle.call(window, warm, { timeout: 3000 });
    else setTimeout(warm, 500);
  }

  if (image.complete) whenIdle();
  else image.addEventListener("load", whenIdle, { once: true });
}

setUpBack();
setUpCopy();
setUpKeyboard();
setUpWarming();

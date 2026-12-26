import type { WarmTarget, WarmTargets } from "@/lib/photo/strip";

/**
 * The previous and next photos, ready before they are asked for: two boxes beside the photo that a swipe
 * brings into view (`swipe.ts`). A box has the photo's size, its colour and its thumbnail at once; after the main
 * image has loaded, idle time adds the image itself, with the `sizes` the next page will start with
 * (panel closed), so that page finds it in the browser's cache. The targets are those of the timeline until
 * the context (album, story, tag, search) replaces them; it also names the thumbnails of their filmstrips.
 */

const SIDES = ["previous", "next"] as const;

let targets: WarmTargets = { previous: null, next: null };
let thumbs: readonly string[] = [];
let started = false;

function isTarget(value: unknown): value is WarmTarget {
  return (
    typeof value === "object" &&
    value !== null &&
    "srcset" in value &&
    typeof value.srcset === "string" &&
    "sizes" in value &&
    typeof value.sizes === "string" &&
    "thumb" in value &&
    typeof value.thumb === "string" &&
    "color" in value &&
    typeof value.color === "string" &&
    "width" in value &&
    typeof value.width === "number" &&
    "height" in value &&
    typeof value.height === "number"
  );
}

function box(side: (typeof SIDES)[number]): HTMLElement | null {
  return document.querySelector<HTMLElement>(`[data-neighbour="${side}"]`);
}

/** Size, colour and thumbnail; the thumbnail is only fetched when a swipe shows the box. */
function outline(): void {
  for (const side of SIDES) {
    const element = box(side);
    if (!element) continue;
    const target = targets[side];
    element.replaceChildren();
    element.hidden = target === null;
    if (!target) continue;
    element.style.setProperty("--w", String(target.width));
    element.style.setProperty("--h", String(target.height));
    element.style.backgroundColor = `#${target.color}`;
    element.style.backgroundImage = `url("${target.thumb}")`;
  }
}

function warm(): void {
  for (const side of SIDES) {
    const target = targets[side];
    const element = box(side);
    if (!target || !element || element.firstChild) continue;
    const image = new Image();
    image.alt = "";
    image.decoding = "async";
    image.sizes = target.sizes;
    image.srcset = target.srcset;
    element.append(image);
  }
  for (const url of thumbs) {
    const image = new Image();
    image.fetchPriority = "low";
    image.src = url;
  }
}

function whenIdle(): void {
  // Safari has no requestIdleCallback.
  const idle: Window["requestIdleCallback"] | undefined = window.requestIdleCallback;
  if (idle) idle.call(window, warm, { timeout: 3000 });
  else setTimeout(warm, 500);
}

/** Replaces the neighbours; works before and after the main image has loaded. */
export function setWarmTargets(next: WarmTargets, stripThumbs: readonly string[] = []): void {
  targets = next;
  thumbs = stripThumbs;
  outline();
  if (started) whenIdle();
}

export function setUpWarming(): void {
  const figure = document.querySelector<HTMLElement>("[data-warm]");
  const image = document.querySelector<HTMLImageElement>("img[data-photo-image]");
  if (!figure || !image) return;
  try {
    const list: unknown = JSON.parse(figure.dataset["warm"] ?? "[]");
    const [previous, next]: unknown[] = Array.isArray(list) ? list : [];
    setWarmTargets({
      previous: isTarget(previous) ? previous : null,
      next: isTarget(next) ? next : null,
    });
  } catch {
    // Without the list nothing is warmed until the context supplies one.
  }
  function begin(): void {
    started = true;
    whenIdle();
  }
  if (image.complete) begin();
  else image.addEventListener("load", begin, { once: true });
}

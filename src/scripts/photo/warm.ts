import type { WarmTarget } from "@/lib/photo/strip";

/**
 * After the main image has loaded, fetches the previous and next photos in idle time. They use
 * the `sizes` the next page will start with (panel closed), so the browser cache is hit. The
 * targets are those of the timeline until the context (album, story, search) replaces them.
 */

/** Kept so that the requests are not abandoned with the images. */
const warmed: HTMLImageElement[] = [];
const requested = new Set<string>();
let targets: WarmTarget[] = [];
let started = false;

function isTarget(value: unknown): value is WarmTarget {
  return (
    typeof value === "object" &&
    value !== null &&
    "srcset" in value &&
    typeof value.srcset === "string" &&
    "sizes" in value &&
    typeof value.sizes === "string"
  );
}

function warm(): void {
  for (const target of targets) {
    if (requested.has(target.srcset)) continue;
    requested.add(target.srcset);
    const preload = new Image();
    preload.decoding = "async";
    preload.sizes = target.sizes;
    preload.srcset = target.srcset;
    warmed.push(preload);
  }
}

function whenIdle(): void {
  // Safari has no requestIdleCallback.
  const idle: Window["requestIdleCallback"] | undefined = window.requestIdleCallback;
  if (idle) idle.call(window, warm, { timeout: 3000 });
  else setTimeout(warm, 500);
}

/** Replaces what is warmed; works before and after the main image has loaded. */
export function setWarmTargets(next: WarmTarget[]): void {
  targets = next;
  if (started) whenIdle();
}

export function setUpWarming(): void {
  const figure = document.querySelector<HTMLElement>("[data-warm]");
  const image = document.querySelector<HTMLImageElement>("img[data-photo-image]");
  if (!figure || !image) return;
  try {
    const list: unknown = JSON.parse(figure.dataset["warm"] ?? "[]");
    if (Array.isArray(list)) targets = list.filter(isTarget);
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

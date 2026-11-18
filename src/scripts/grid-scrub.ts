import { spriteBackgroundPosition, spriteCellAt, spriteProgress } from "@/lib/grid/video";
import { onPageRestore } from "@/scripts/page-lifecycle";

/**
 * Hover scrubbing of video tiles in the justified grids (timeline, album, results): while a mouse
 * moves across a tile, its sprite (3 x 3 frames, `data-sprite`) shows the frame at the pointer's
 * horizontal position. One listener set on the document serves tiles that are added later (the
 * timeline's incremental rendering, search batches). Only for a fine hovering pointer and without
 * reduced motion; touch and pen never start it, so no sprite is fetched on a phone. The sprite is
 * fetched on the first hover, and the poster stays until it has decoded. The overlay is added and
 * removed with the hover (no layout, nothing left behind), and dropped on a bfcache restore.
 */

const TILE = ".tl-item[data-sprite]";
const HOVER = "(hover: hover) and (pointer: fine)";
const MOTION = "(prefers-reduced-motion: reduce)";

type Sprite = { state: "loading" | "ready" | "failed" };

/** Sprites asked for by URL: each is fetched once, however often the tile is hovered. */
const sprites = new Map<string, Sprite>();

let active: HTMLElement | null = null;
let overlay: HTMLElement | null = null;
let line: HTMLElement | null = null;
let pointerX = 0;

function allowed(event: PointerEvent): boolean {
  if (event.pointerType !== "mouse") return false;
  return matchMedia(HOVER).matches && !matchMedia(MOTION).matches;
}

function tileOf(target: EventTarget | null): HTMLElement | null {
  return target instanceof Element ? target.closest<HTMLElement>(TILE) : null;
}

/** Shows the frame under the pointer and moves the progress line. */
function update(): void {
  if (!active || !overlay || !line) return;
  const rect = active.getBoundingClientRect();
  const cell = spriteCellAt(pointerX - rect.left, rect.width);
  overlay.style.backgroundPosition = spriteBackgroundPosition(cell);
  line.style.setProperty("--progress", String(spriteProgress(cell)));
}

function reset(): void {
  overlay?.remove();
  line?.remove();
  overlay = null;
  line = null;
  active = null;
}

function show(tile: HTMLElement, url: string): void {
  overlay = document.createElement("span");
  overlay.className = "tl-scrub";
  overlay.setAttribute("aria-hidden", "true");
  overlay.style.backgroundImage = `url("${url}")`;
  line = document.createElement("span");
  line.className = "tl-scrub-line";
  line.setAttribute("aria-hidden", "true");
  tile.append(overlay, line);
  update();
}

function start(tile: HTMLElement): void {
  const url = tile.dataset["sprite"];
  if (url === undefined || url === "") return;
  reset();
  active = tile;
  const known = sprites.get(url);
  if (known?.state === "ready") {
    show(tile, url);
    return;
  }
  if (known) return;
  const entry: Sprite = { state: "loading" };
  sprites.set(url, entry);
  const image = new Image();
  image.src = url;
  image
    .decode()
    .then(() => {
      entry.state = "ready";
      // The pointer may have moved on while the sprite was loading.
      if (active === tile && !overlay) show(tile, url);
    })
    .catch(() => {
      // The poster stays; a failed sprite is not asked for again this visit.
      entry.state = "failed";
    });
}

export function initGridScrub(): void {
  document.addEventListener("pointerover", (event) => {
    const tile = tileOf(event.target);
    if (!tile || !allowed(event)) return;
    // Moving between the children of one tile (the poster, the badge) is not entering it.
    const from = event.relatedTarget;
    if (tile === active && from instanceof Node && tile.contains(from)) return;
    pointerX = event.clientX;
    start(tile);
  });

  document.addEventListener("pointerout", (event) => {
    if (!active) return;
    const next = event.relatedTarget;
    if (next instanceof Node && active.contains(next)) return;
    if (tileOf(event.target) === active) reset();
  });

  document.addEventListener("pointermove", (event) => {
    if (!active) return;
    pointerX = event.clientX;
    update();
  });

  onPageRestore(reset);
}

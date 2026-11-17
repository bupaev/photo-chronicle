import { overlays, type OverlayId, type OverlayModule, type OverlayOptions } from "./registry";

/**
 * The overlay host: the single source of truth for which overlay is open, as `data-overlay` on
 * `<html>` (`palette`, `settings` or `shortcuts`; absent when none is). The policy is the same
 * for all of them: one overlay at a time; opening while another is open is ignored, except as an
 * explicit replacement (`replaceOverlay`, the hand-offs from the settings panel and the palette).
 * An overlay's code is imported on its first use (a failed import is tried again next time).
 *
 * This module has no side effects and stays small: it is in the initial load of every page, and
 * the overlay modules import it too.
 */

const ATTRIBUTE = "data-overlay";
const root = document.documentElement;

const loads = new Map<OverlayId, Promise<OverlayModule>>();
/** Bumped by every open and close, so that an open that was overtaken does not complete. */
let generation = 0;

export function isOverlayId(value: unknown): value is OverlayId {
  return overlays.some((overlay) => overlay.id === value);
}

function load(id: OverlayId): Promise<OverlayModule> {
  const known = loads.get(id);
  if (known) return known;
  const entry = overlays.find((overlay) => overlay.id === id);
  if (!entry) return Promise.reject(new Error(`Unknown overlay ${id}`));
  const loading = entry.load().catch((error: unknown) => {
    loads.delete(id);
    throw error;
  });
  loads.set(id, loading);
  return loading;
}

/** The open overlay, or null. */
export function activeOverlay(): OverlayId | null {
  const value = root.getAttribute(ATTRIBUTE);
  return isOverlayId(value) ? value : null;
}

function release(id: OverlayId): void {
  if (activeOverlay() !== id) return;
  generation += 1;
  root.removeAttribute(ATTRIBUTE);
}

/** Opens an overlay; ignored while another one is open. */
export async function openOverlay(id: OverlayId, options?: OverlayOptions): Promise<void> {
  if (activeOverlay() !== null) return;
  generation += 1;
  const mine = generation;
  root.setAttribute(ATTRIBUTE, id);
  try {
    const module = await load(id);
    if (generation !== mine) return;
    const ready = await module.prepare(options);
    // Closed or replaced while the module was preparing: nothing is shown, nothing to undo.
    if (generation !== mine) return;
    if (ready) module.show(options);
    else release(id);
  } catch {
    release(id);
  }
}

export function closeOverlay(): void {
  const id = activeOverlay();
  if (id === null) return;
  release(id);
  void load(id).then(
    (module) => module.close(),
    () => undefined,
  );
}

/** Closes the overlay that is open and opens this one, or only opens it when none is open. */
export function toggleOverlay(id: OverlayId): void {
  const active = activeOverlay();
  if (active === id) closeOverlay();
  else if (active === null) void openOverlay(id);
}

/**
 * Opens an overlay in place of the one that is open: the first closes (and gives the focus back
 * to where it came from), the next frame the new one opens.
 */
export function replaceOverlay(id: OverlayId, options?: OverlayOptions): void {
  closeOverlay();
  requestAnimationFrame(() => {
    void openOverlay(id, options);
  });
}

/** For `bindDialog`: the overlay closed by itself (Escape, the backdrop, its close button). */
export function overlayClosed(id: OverlayId): void {
  release(id);
}

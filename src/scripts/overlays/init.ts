import { ariaKeyShortcuts } from "@/lib/shortcuts/markup";
import { isApplePlatform } from "@/lib/shortcuts/platform";
import { allShortcuts, isDispatchedId, shortcutToggling } from "@/lib/shortcuts/registry";
import { onShortcut } from "@/scripts/hotkeys";
import { onPageLeave } from "@/scripts/page-lifecycle";
import {
  activeOverlay,
  closeOverlay,
  isOverlayId,
  openOverlay,
  replaceOverlay,
  toggleOverlay,
} from "./host";

/**
 * Wires the overlays to the page: triggers declared in markup with `data-overlay-trigger="<id>"`
 * and the key of every overlay that has one (`toggles` in the shortcut registry).
 *
 * With JavaScript a trigger says that it opens a dialog and which key does the same
 * (`aria-keyshortcuts`, from the registry); a click opens the overlay, or, on a trigger inside an
 * open overlay, replaces it.
 */

const SELECTOR = "[data-overlay-trigger]";

function overlayOf(trigger: Element): string | undefined {
  return trigger instanceof HTMLElement ? trigger.dataset["overlayTrigger"] : undefined;
}

function onClick(event: MouseEvent): void {
  if (event.defaultPrevented || event.button !== 0) return;
  if (!(event.target instanceof Element)) return;
  const trigger = event.target.closest(SELECTOR);
  if (!trigger) return;
  const id = overlayOf(trigger);
  if (!isOverlayId(id)) return;
  // A link keeps its own meaning with a modifier (open in a new tab).
  const modified = event.metaKey || event.ctrlKey || event.shiftKey || event.altKey;
  if (trigger instanceof HTMLAnchorElement && modified) return;
  event.preventDefault();
  // Safari does not focus a button that was clicked, so the dialog would have nothing to give the
  // focus back to when it closes (it returns it to the element focused at opening).
  if (trigger instanceof HTMLElement && !trigger.closest("dialog")) {
    trigger.focus({ preventScroll: true });
  }
  if (activeOverlay() !== null && trigger.closest("dialog")) replaceOverlay(id);
  else void openOverlay(id);
}

/** Says on every trigger inside `root` that it opens a dialog, and which key does the same. */
export function describeTriggers(root: ParentNode): void {
  const apple = isApplePlatform();
  for (const trigger of root.querySelectorAll(SELECTOR)) {
    const id = overlayOf(trigger);
    if (!isOverlayId(id)) continue;
    trigger.setAttribute("aria-haspopup", "dialog");
    const shortcut = shortcutToggling(id);
    const keys = shortcut ? ariaKeyShortcuts(shortcut, apple) : "";
    if (keys !== "") trigger.setAttribute("aria-keyshortcuts", keys);
  }
}

export function initOverlays(): void {
  describeTriggers(document);
  document.addEventListener("click", onClick);
  // A modal must not be waiting in a page that comes back from the back/forward cache.
  onPageLeave(closeOverlay);

  for (const shortcut of allShortcuts()) {
    const overlay = shortcut.toggles;
    if (!isDispatchedId(shortcut.id) || !isOverlayId(overlay)) continue;
    // Registered from the registry: a new overlay with a key needs no handler of its own.
    onShortcut(shortcut.id, () => toggleOverlay(overlay));
  }
}

import { ariaKeyShortcuts } from "@/lib/shortcuts/markup";
import { shortcutToggling } from "@/lib/shortcuts/registry";
import { isApplePlatform } from "@/lib/shortcuts/platform";
import { isOverlayId, openOverlay, replaceOverlay, activeOverlay } from "./host";

/**
 * Overlay triggers are declared in markup with `data-overlay-trigger="<id>"`. With JavaScript they
 * say that they open a dialog and which key does the same (`aria-keyshortcuts`, from the shortcut
 * registry); a click opens the overlay, or, on a trigger inside an open overlay, replaces it.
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
  if (activeOverlay() !== null && trigger.closest("ui-dialog, ui-drawer")) replaceOverlay(id);
  else void openOverlay(id);
}

export function initOverlayTriggers(): void {
  const apple = isApplePlatform();
  for (const trigger of document.querySelectorAll(SELECTOR)) {
    const id = overlayOf(trigger);
    if (!isOverlayId(id)) continue;
    trigger.setAttribute("aria-haspopup", "dialog");
    const shortcut = shortcutToggling(id);
    const keys = shortcut ? ariaKeyShortcuts(shortcut, apple) : "";
    if (keys !== "") trigger.setAttribute("aria-keyshortcuts", keys);
  }
  document.addEventListener("click", onClick);
}

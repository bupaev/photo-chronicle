import { isApplePlatform } from "@/lib/shortcuts/platform";
import { shortcutKey } from "@/lib/shortcuts/registry";
import { activeOverlay, openOverlay, toggleOverlay } from "./host";

/** Temporary: the overlay keys until the hotkey dispatcher takes them over. */

const apple = isApplePlatform();
const SEARCH_MOD = shortcutKey("search", 0, 1);
const SEARCH_SLASH = shortcutKey("search", 1, 0);
const HELP = shortcutKey("help");
const SETTINGS = shortcutKey("settings");

function isEditable(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || target.closest("input, textarea, select") !== null;
}

/** Text fields only: a switch, a slider or a segment in the panel must not swallow the key. */
function isTextEntry(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable || target.closest("textarea, select") !== null) return true;
  return target.closest("input:not([type=range], [type=checkbox], [type=radio])") !== null;
}

export function initOverlayKeys(): void {
  document.addEventListener("keydown", (event) => {
    if (event.defaultPrevented || event.isComposing) return;
    const active = activeOverlay();
    const modifier = apple ? event.metaKey : event.ctrlKey;
    if (!event.altKey && modifier && !event.shiftKey && event.key.toLowerCase() === SEARCH_MOD) {
      event.preventDefault();
      // The browser shortcut is still ours, but another overlay is not interrupted.
      if (active === null || active === "palette") toggleOverlay("palette");
      return;
    }
    if (event.key === SEARCH_SLASH && !event.altKey && !event.metaKey && !event.ctrlKey) {
      if (isEditable(event.target) || active !== null) return;
      event.preventDefault();
      void openOverlay("palette");
      return;
    }
    if (event.key === SETTINGS && !(event.metaKey || event.ctrlKey || event.altKey || event.shiftKey)) {
      if (isTextEntry(event.target)) return;
      if (active !== null && active !== "settings") return;
      event.preventDefault();
      toggleOverlay("settings");
      return;
    }
    if (event.key === HELP && !event.metaKey && !(event.ctrlKey && !event.getModifierState("AltGraph"))) {
      if (isEditable(event.target)) return;
      if (active !== null && active !== "shortcuts") return;
      event.preventDefault();
      toggleOverlay("shortcuts");
    }
  });
}

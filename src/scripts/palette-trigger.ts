/**
 * The only palette code in the initial load: Cmd/Ctrl+K, "/" and the Search buttons open the
 * palette, whose dialog, command list and data are loaded on the first use.
 */

import { isApplePlatform } from "@/lib/shortcuts/platform";
import { shortcutKey } from "@/lib/shortcuts/registry";
import { modalOpen } from "@/scripts/modal-state";

const TOGGLE_KEY = shortcutKey("search", 0, 1);
const OPEN_KEY = shortcutKey("search", 1, 0);

let loading: Promise<typeof import("./overlays/palette")> | undefined;

function load(): Promise<typeof import("./overlays/palette")> {
  loading ??= import("./overlays/palette").catch((error: unknown) => {
    loading = undefined;
    throw error;
  });
  return loading;
}

function open(toggle: boolean): void {
  load().then(
    (palette) => (toggle ? palette.togglePalette() : palette.openPalette()),
    () => undefined,
  );
}

const apple = isApplePlatform();

function isEditable(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || target.closest("input, textarea, select") !== null;
}

document.addEventListener("keydown", (event) => {
  if (event.defaultPrevented || event.altKey || event.isComposing) return;
  const modifier = apple ? event.metaKey : event.ctrlKey;
  if (modifier && !event.shiftKey && event.key.toLowerCase() === TOGGLE_KEY) {
    event.preventDefault();
    // The browser shortcut is still ours, but another modal dialog is not interrupted.
    const root = document.documentElement;
    if (root.hasAttribute("data-shortcuts-open") || root.hasAttribute("data-settings-open")) {
      return;
    }
    open(true);
    return;
  }
  if (event.key !== OPEN_KEY || event.metaKey || event.ctrlKey) return;
  if (isEditable(event.target) || modalOpen()) return;
  event.preventDefault();
  open(false);
});

document.addEventListener("click", (event) => {
  if (event.defaultPrevented || event.button !== 0) return;
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  if (!(event.target instanceof Element)) return;
  if (!event.target.closest("[data-palette-trigger]")) return;
  event.preventDefault();
  open(false);
});

// With JavaScript the Search links open the palette, so they say so.
for (const opener of document.querySelectorAll("[data-palette-trigger]")) {
  opener.setAttribute("aria-haspopup", "dialog");
  opener.setAttribute("aria-keyshortcuts", apple ? "Meta+K" : "Control+K");
}

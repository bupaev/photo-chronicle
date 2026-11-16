import { shortcutKey } from "@/lib/shortcuts/registry";
import { modalOpen } from "@/scripts/modal-state";

/**
 * The only settings code in the initial load: the `s` key and the `[data-settings-trigger]`
 * buttons open the panel, which (dialog or sheet, with its controls) is loaded on first use.
 */

const SETTINGS_KEY = shortcutKey("settings");
const OPEN_ATTRIBUTE = "data-settings-open";

let loading: Promise<typeof import("./overlays/settings")> | undefined;

function load(): Promise<typeof import("./overlays/settings")> {
  loading ??= import("./overlays/settings").catch((error: unknown) => {
    loading = undefined;
    throw error;
  });
  return loading;
}

function toggle(): void {
  load().then(
    (panel) => panel.toggleSettings(),
    () => undefined,
  );
}

/** Text fields only: a switch, a slider or a segment in the panel must not swallow the key. */
function isTextEntry(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable || target.closest("textarea, select") !== null)
    return true;
  return (
    target.closest("input:not([type=range], [type=checkbox], [type=radio])") !== null
  );
}

document.addEventListener("keydown", (event) => {
  if (event.key !== SETTINGS_KEY || event.defaultPrevented || event.isComposing) return;
  if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
  if (isTextEntry(event.target)) return;
  const open = document.documentElement.hasAttribute(OPEN_ATTRIBUTE);
  // Another dialog has its own keys; this one only closes itself.
  if (!open && modalOpen()) return;
  event.preventDefault();
  toggle();
});

document.addEventListener("click", (event) => {
  if (event.defaultPrevented || event.button !== 0) return;
  if (!(event.target instanceof Element)) return;
  if (!event.target.closest("[data-settings-trigger]")) return;
  event.preventDefault();
  toggle();
});

for (const opener of document.querySelectorAll("[data-settings-trigger]")) {
  opener.setAttribute("aria-haspopup", "dialog");
  opener.setAttribute("aria-keyshortcuts", SETTINGS_KEY);
}

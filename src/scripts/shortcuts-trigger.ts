import { shortcutKey } from "@/lib/shortcuts/registry";
import { modalOpen } from "@/scripts/modal-state";

/**
 * The only shortcuts-dialog code in the initial load: the `?` key and the buttons open the
 * dialog, which is loaded on the first use.
 */

const HELP_KEY = shortcutKey("help");
const OPEN_ATTRIBUTE = "data-shortcuts-open";

let loading: Promise<typeof import("./overlays/shortcuts")> | undefined;

function load(): Promise<typeof import("./overlays/shortcuts")> {
  loading ??= import("./overlays/shortcuts").catch((error: unknown) => {
    loading = undefined;
    throw error;
  });
  return loading;
}

function toggle(): void {
  load().then(
    (dialog) => dialog.toggleShortcuts(),
    () => undefined,
  );
}

function isEditable(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || target.closest("input, textarea, select") !== null;
}

document.addEventListener("keydown", (event) => {
  // Match the character, not the key position: "?" is Shift+/ on a US layout but another
  // key elsewhere, and it never collides with "/" (the palette), which is a different character.
  if (event.key !== HELP_KEY || event.defaultPrevented || event.isComposing) return;
  if (event.metaKey || (event.ctrlKey && !event.getModifierState("AltGraph"))) return;
  if (isEditable(event.target)) return;
  const open = document.documentElement.hasAttribute(OPEN_ATTRIBUTE);
  // Another dialog (the palette) has its own keys; this one only closes itself.
  if (!open && modalOpen()) return;
  event.preventDefault();
  toggle();
});

document.addEventListener("click", (event) => {
  if (event.defaultPrevented || event.button !== 0) return;
  if (!(event.target instanceof Element)) return;
  if (!event.target.closest("[data-shortcuts-trigger]")) return;
  event.preventDefault();
  toggle();
});

for (const opener of document.querySelectorAll("[data-shortcuts-trigger]")) {
  opener.setAttribute("aria-haspopup", "dialog");
  opener.setAttribute("aria-keyshortcuts", HELP_KEY);
}

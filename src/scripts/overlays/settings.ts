/**
 * The settings panel, loaded the first time it is opened: a `ui-dialog` from 769 px, a
 * `ui-drawer` (bottom sheet) below, both holding the same controls (see `components/settings`).
 * The controls are bound by `preferences.ts`; this module only opens and closes the container.
 * ui-sdk provides the focus trap, Escape, the backdrop, the inert page and the return of focus.
 */
import { MOBILE_QUERY } from "@/lib/layout";

const OPEN_ATTRIBUTE = "data-settings-open";

const dialog = document.querySelector<HTMLElement>("ui-dialog[data-settings-dialog]");
const drawer = document.querySelector<HTMLElement>("ui-drawer[data-settings-drawer]");

/** Shown while the panel is open, so that only that container is closed again. */
let active: HTMLElement | null = null;

function isOpen(): boolean {
  return document.documentElement.hasAttribute(OPEN_ATTRIBUTE);
}

/** Escape, the backdrop and the close button close the panel; the page is live again. */
function onOpenChange(event: Event): void {
  if (!(event instanceof CustomEvent)) return;
  if (event.detail?.value === false) {
    document.documentElement.removeAttribute(OPEN_ATTRIBUTE);
    active = null;
  }
}

dialog?.addEventListener("openchange", onOpenChange);
drawer?.addEventListener("openchange", onOpenChange);

function closeSettings(): void {
  if (active) Reflect.set(active, "open", false);
  document.documentElement.removeAttribute(OPEN_ATTRIBUTE);
  active = null;
}

export async function openSettings(): Promise<void> {
  if (isOpen()) return;
  const phone = matchMedia(MOBILE_QUERY).matches;
  const container = phone ? drawer : dialog;
  if (!container) return;
  await Promise.all([
    import("@ui-sdk/web/segmented-control"),
    phone ? import("@ui-sdk/web/drawer") : import("@ui-sdk/web/dialog"),
  ]);
  await customElements.whenDefined(phone ? "ui-drawer" : "ui-dialog");
  active = container;
  document.documentElement.setAttribute(OPEN_ATTRIBUTE, "");
  Reflect.set(container, "open", true);
}

export async function toggleSettings(): Promise<void> {
  if (isOpen()) closeSettings();
  else await openSettings();
}

/**
 * "Keyboard shortcuts" in the panel: the panel closes (focus returns to where it came from) and
 * the shortcuts dialog opens in its place.
 */
document.addEventListener("click", (event) => {
  if (!(event.target instanceof Element)) return;
  if (!event.target.closest("[data-settings-shortcuts]")) return;
  closeSettings();
  requestAnimationFrame(() => {
    void import("@/scripts/overlays/shortcuts").then((shortcuts) => shortcuts.openShortcuts());
  });
});

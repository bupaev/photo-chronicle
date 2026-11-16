import "@ui-sdk/web/dialog";
import { isApplePlatform } from "@/lib/shortcuts/platform";
import { renderShortcuts } from "@/lib/shortcuts/markup";
import type { PageKind } from "@/lib/shortcuts/registry";

/**
 * The keyboard-shortcuts dialog: a `ui-dialog` loaded the first time it is opened. The list comes
 * from the registry (`lib/shortcuts`); the ui-sdk dialog provides the focus trap, Escape, the
 * backdrop, the inert page and the return of focus to the element that opened it.
 */

const OPEN_ATTRIBUTE = "data-shortcuts-open";

const dialog = document.querySelector<HTMLElement>("ui-dialog[data-shortcuts]");
const body = dialog?.querySelector<HTMLElement>("[data-shortcuts-body]") ?? null;

function isOpen(): boolean {
  return document.documentElement.hasAttribute(OPEN_ATTRIBUTE);
}

function setOpen(value: boolean): void {
  if (!dialog) return;
  if (value) document.documentElement.setAttribute(OPEN_ATTRIBUTE, "");
  else document.documentElement.removeAttribute(OPEN_ATTRIBUTE);
  Reflect.set(dialog, "open", value);
}

/** The groups that belong to the page are listed first. */
function pageKind(): PageKind {
  if (document.querySelector("[data-photo-id]")) return "photo";
  if (document.querySelector(".tl-root")) return "grid";
  if (document.querySelector("#map")) return "map";
  return "other";
}

/** Escape, the backdrop and the close button close the dialog; the page is live again. */
function onOpenChange(event: Event): void {
  if (!(event instanceof CustomEvent)) return;
  if (event.detail?.value === false) {
    document.documentElement.removeAttribute(OPEN_ATTRIBUTE);
  }
}

dialog?.addEventListener("openchange", onOpenChange);

export async function openShortcuts(): Promise<void> {
  if (!dialog || !body) return;
  await customElements.whenDefined("ui-dialog");
  body.innerHTML = renderShortcuts(pageKind(), isApplePlatform());
  body.scrollTop = 0;
  setOpen(true);
}

export async function toggleShortcuts(): Promise<void> {
  if (isOpen()) setOpen(false);
  else await openShortcuts();
}

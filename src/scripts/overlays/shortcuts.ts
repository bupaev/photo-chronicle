import "@ui-sdk/web/dialog";
import { isApplePlatform } from "@/lib/shortcuts/platform";
import { renderShortcuts } from "@/lib/shortcuts/markup";
import type { PageKind } from "@/lib/shortcuts/registry";
import { bindDialog } from "./bind-dialog";

/**
 * The keyboard-shortcuts dialog: a `ui-dialog` loaded the first time it is opened. The list comes
 * from the registry (`lib/shortcuts`).
 */

const dialog = document.querySelector<HTMLElement>("ui-dialog[data-shortcuts]");
const body = dialog?.querySelector<HTMLElement>("[data-shortcuts-body]") ?? null;
const binding = dialog ? bindDialog(dialog, "shortcuts") : null;

/** The groups that belong to the page are listed first. */
function pageKind(): PageKind {
  if (document.querySelector("[data-photo-id]")) return "photo";
  if (document.querySelector(".tl-root")) return "grid";
  if (document.querySelector("#map")) return "map";
  return "other";
}

export async function open(): Promise<boolean> {
  if (!binding || !body) return false;
  await customElements.whenDefined("ui-dialog");
  body.innerHTML = renderShortcuts(pageKind(), isApplePlatform());
  body.scrollTop = 0;
  binding.show();
  return true;
}

export function close(): void {
  binding?.hide();
}

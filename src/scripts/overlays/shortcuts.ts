import "@ui-sdk/web/dialog";
import { isApplePlatform } from "@/lib/shortcuts/platform";
import { renderShortcuts } from "@/lib/shortcuts/markup";
import { pageKind } from "@/scripts/page-kind";
import { bindDialog } from "./bind-dialog";

/**
 * The keyboard-shortcuts dialog: a `ui-dialog` loaded the first time it is opened. The list comes
 * from the registry (`lib/shortcuts`).
 */

const dialog = document.querySelector<HTMLElement>("ui-dialog[data-shortcuts]");
const body = dialog?.querySelector<HTMLElement>("[data-shortcuts-body]") ?? null;
const binding = dialog ? bindDialog(dialog, "shortcuts") : null;

export async function prepare(): Promise<boolean> {
  if (!binding || !body) return false;
  await customElements.whenDefined("ui-dialog");
  return true;
}

export function show(): void {
  if (!binding || !body) return;
  body.innerHTML = renderShortcuts(pageKind(), isApplePlatform());
  body.scrollTop = 0;
  binding.show();
}

export function close(): void {
  binding?.hide();
}

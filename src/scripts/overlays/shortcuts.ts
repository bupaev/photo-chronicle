import { isApplePlatform } from "@/lib/shortcuts/platform";
import { renderShortcuts } from "@/lib/shortcuts/markup";
import { pageKind } from "@/scripts/page-kind";
import { bindDialog } from "./bind-dialog";

/**
 * The keyboard-shortcuts dialog, loaded the first time it is opened. The list comes from the
 * registry (`lib/shortcuts`).
 */

const binding = bindDialog("shortcuts");
const body = binding?.element.querySelector<HTMLElement>("[data-shortcuts-body]") ?? null;

export function prepare(): Promise<boolean> {
  return Promise.resolve(body !== null);
}

export function show(): void {
  if (!binding || !body) return;
  body.innerHTML = renderShortcuts(pageKind(), isApplePlatform());
  binding.show();
  binding.element.scrollTop = 0;
}

export function close(): void {
  binding?.hide();
}

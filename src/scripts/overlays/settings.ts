/**
 * The settings panel, loaded the first time it is opened: one dialog, centred from 769 px and a
 * bottom sheet below (CSS, see `components/dialog-shell`). The controls are bound by
 * `preferences/bind.ts`; this module only opens and closes the container.
 */
import { bindPreferenceControls } from "@/scripts/preferences/bind";
import { bindDialog } from "./bind-dialog";
import { bindSheetDrag } from "./sheet-drag";

const binding = bindDialog("settings");
if (binding) bindSheetDrag(binding.element, () => binding.element.close());

export function prepare(): Promise<boolean> {
  return Promise.resolve(binding !== null);
}

export function show(): void {
  // The controls show the stored choices before the panel appears.
  bindPreferenceControls();
  binding?.show();
}

export function close(): void {
  binding?.hide();
}

/**
 * The settings panel, loaded the first time it is opened: a `ui-dialog` from 769 px, a
 * `ui-drawer` (bottom sheet) below, both holding the same controls (see `components/settings`).
 * The controls are bound by `preferences.ts`; this module only opens and closes the container.
 */
import { MOBILE_QUERY } from "@/lib/layout";
import { bindPreferenceControls } from "@/scripts/preferences/bind";
import { bindDialog, type DialogBinding } from "./bind-dialog";

/** Shown while the panel is open, so that only that container is closed again. */
let active: DialogBinding | null = null;

const dialog = document.querySelector<HTMLElement>("ui-dialog[data-settings-dialog]");
const drawer = document.querySelector<HTMLElement>("ui-drawer[data-settings-drawer]");
const forget = (): void => {
  active = null;
};
const dialogBinding = dialog ? bindDialog(dialog, "settings", forget) : null;
const drawerBinding = drawer ? bindDialog(drawer, "settings", forget) : null;

/** The container chosen when preparing, so `show` needs no second look at the viewport. */
let prepared: DialogBinding | null = null;

export async function prepare(): Promise<boolean> {
  const phone = matchMedia(MOBILE_QUERY).matches;
  const binding = phone ? drawerBinding : dialogBinding;
  if (!binding) return false;
  await Promise.all([
    import("@ui-sdk/web/segmented-control"),
    phone ? import("@ui-sdk/web/drawer") : import("@ui-sdk/web/dialog"),
  ]);
  await customElements.whenDefined(phone ? "ui-drawer" : "ui-dialog");
  prepared = binding;
  return true;
}

export function show(): void {
  if (!prepared) return;
  // The controls show the stored choices before the panel appears.
  bindPreferenceControls();
  active = prepared;
  prepared.show();
}

export function close(): void {
  active?.hide();
  active = null;
}

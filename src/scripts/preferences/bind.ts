import { bindControls } from "./controls";
import { preferenceInstances } from "./index";

/** Binds the controls in the markup to the preferences (once); the controls are not needed before they are shown. */

let bound = false;

export function bindPreferenceControls(): void {
  if (bound) return;
  bound = true;
  const { store, theme } = preferenceInstances();
  bindControls(store, theme);
}

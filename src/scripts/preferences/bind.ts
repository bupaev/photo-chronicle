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

/** Binds the controls inside `root`, markup that has come in after the page load, until `signal` aborts. */
export function bindPreferenceControlsIn(root: ParentNode, signal: AbortSignal): void {
  const { store, theme } = preferenceInstances();
  signal.addEventListener("abort", bindControls(store, theme, root), { once: true });
}

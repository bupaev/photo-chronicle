/**
 * The modal dialogs mark themselves on `<html>` while they are open (`data-palette-open`,
 * `data-shortcuts-open`, `data-settings-open`). The page's own keys and gestures stand back for any of them.
 */
const ATTRIBUTES = [
  "data-palette-open",
  "data-shortcuts-open",
  "data-settings-open",
] as const;

export function modalOpen(): boolean {
  return ATTRIBUTES.some((name) => document.documentElement.hasAttribute(name));
}

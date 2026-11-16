import {
  isGridScale,
  preferenceDefinitions,
  THEME_ATTRIBUTE,
  THEME_COOKIE,
  THEME_COOKIE_DOMAIN,
  THEME_COOKIE_MAX_AGE,
  type PreferenceName,
} from "@/lib/preferences-config";
import { en } from "@/i18n/en";
import { sizesFor } from "@/lib/timeline/sizes";

/**
 * Owns the view preferences on `<html>` (the boot script in the layout restores them before
 * first paint): reads, validates, writes and persists them, keeps every control in step
 * (`aria-pressed`, selected segment) and updates the `sizes` of timeline images.
 */

export type Theme = "light" | "dark";

const root = document.documentElement;

function isPreferenceName(value: unknown): value is PreferenceName {
  return typeof value === "string" && value in preferenceDefinitions;
}

export function getPreference(name: PreferenceName): string {
  const definition = preferenceDefinitions[name];
  const current = root.getAttribute(definition.attribute);
  return definition.values.find((value) => value === current) ?? definition.fallback;
}

export function getTheme(): Theme {
  return root.getAttribute(THEME_ATTRIBUTE) === "dark" ? "dark" : "light";
}

function themeCookie(theme: Theme): string {
  const host = location.hostname;
  const shared = host === "paulbu.com" || host.endsWith(THEME_COOKIE_DOMAIN);
  const domain = shared ? `; domain=${THEME_COOKIE_DOMAIN}` : "";
  return `${THEME_COOKIE}=${theme}; max-age=${THEME_COOKIE_MAX_AGE}; path=/; samesite=lax${domain}`;
}

export function setTheme(theme: Theme): void {
  root.setAttribute(THEME_ATTRIBUTE, theme);
  document.cookie = themeCookie(theme);
  syncControls();
}

export function setPreference(name: PreferenceName, value: string): void {
  const definition = preferenceDefinitions[name];
  const next = definition.values.find((candidate) => candidate === value);
  if (next === undefined) return;
  root.setAttribute(definition.attribute, next);
  try {
    localStorage.setItem(definition.storageKey, next);
  } catch {
    // Storage can be blocked; the choice then lasts until the page is closed.
  }
  syncControls();
  if (name === "gridScale") updateImageSizes();
}

/** Timeline images only: `sizes` depends on the grid scale. */
function updateImageSizes(): void {
  const scale = getPreference("gridScale");
  if (!isGridScale(scale)) return;
  for (const image of document.querySelectorAll<HTMLImageElement>(".tl-item img")) {
    const ratio = Number(image.getAttribute("width")) / Number(image.getAttribute("height"));
    if (Number.isFinite(ratio) && ratio > 0) image.sizes = sizesFor(scale, ratio);
  }
}

function syncControls(): void {
  const grouping = getPreference("dateGrouping") === "on";
  for (const button of document.querySelectorAll<HTMLButtonElement>("[data-pref-toggle]")) {
    if (button.dataset["prefToggle"] === "dateGrouping") {
      button.setAttribute("aria-pressed", String(grouping));
    }
  }
  for (const button of document.querySelectorAll<HTMLButtonElement>("[data-theme-toggle]")) {
    // Not a pressed button: the visible word is the current theme and the name says what a press does.
    button.setAttribute(
      "aria-label",
      getTheme() === "dark" ? en.controls.themeIsDark : en.controls.themeIsLight,
    );
  }
  const scale = getPreference("gridScale");
  for (const control of document.querySelectorAll("ui-segmented-control[data-pref]")) {
    if (control.getAttribute("value") !== scale) control.setAttribute("value", scale);
  }
}

function bindControls(): void {
  for (const button of document.querySelectorAll<HTMLButtonElement>("[data-pref-toggle]")) {
    const name = button.dataset["prefToggle"];
    if (name !== "dateGrouping") continue;
    button.addEventListener("click", () => {
      setPreference(name, getPreference(name) === "on" ? "off" : "on");
    });
  }
  for (const button of document.querySelectorAll<HTMLButtonElement>("[data-theme-toggle]")) {
    button.addEventListener("click", () => setTheme(getTheme() === "dark" ? "light" : "dark"));
  }
  for (const control of document.querySelectorAll("ui-segmented-control[data-pref]")) {
    const name = control.getAttribute("data-pref");
    if (!isPreferenceName(name)) continue;
    control.addEventListener("valuechange", (event) => {
      if (!(event instanceof CustomEvent)) return;
      const value: unknown = event.detail?.value;
      if (typeof value === "string") setPreference(name, value);
    });
  }
}

/** Another tab changed a preference: follow it. */
function followOtherTabs(event: StorageEvent): void {
  for (const [name, definition] of Object.entries(preferenceDefinitions)) {
    if (event.key !== definition.storageKey || !isPreferenceName(name)) continue;
    const value = event.newValue;
    if (value !== null) setPreference(name, value);
  }
}

bindControls();
syncControls();
updateImageSizes();
window.addEventListener("storage", followOtherTabs);
window.addEventListener("pageshow", (event) => {
  if (event.persisted) syncControls();
});

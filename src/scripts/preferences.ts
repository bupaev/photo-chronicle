import {
  isGridScale,
  preferenceDefinitions,
  THEME_ATTRIBUTE,
  THEME_COOKIE,
  THEME_COOKIE_DOMAIN,
  THEME_COOKIE_MAX_AGE,
  THEME_SETTING_ATTRIBUTE,
  type PreferenceName,
} from "@/lib/preferences-config";
import {
  resolveTheme,
  themeFromCookie,
  type Theme,
  type ThemeSetting,
} from "@/lib/theme";
import { photoSizes } from "@/lib/photo/sizes";
import { en } from "@/i18n/en";
import { fill } from "@/i18n/format";
import { gapBase, parseGapIndex } from "@/lib/timeline/gap";
import { sizesFor } from "@/lib/timeline/sizes";

/**
 * Owns the view preferences on `<html>` (the boot script in the layout restores them before
 * first paint): reads, validates, writes and persists them, keeps every control in step
 * (`aria-pressed`, selected segment) and updates the `sizes` of timeline and photo images.
 */

/** Two-state toggles: the preference and the value that means "pressed". */
const TOGGLES = {
  dateGrouping: { on: "on", off: "off" },
  infoPanel: { on: "open", off: "closed" },
} as const;

type ToggleName = keyof typeof TOGGLES;

function isToggleName(value: unknown): value is ToggleName {
  return typeof value === "string" && value in TOGGLES;
}

/** Fired on `document` after a preference changed; `detail.name` is the `PreferenceName`. */
export const PREFERENCE_EVENT = "pc:preferencechange";

const root = document.documentElement;

function isPreferenceName(value: unknown): value is PreferenceName {
  return typeof value === "string" && value in preferenceDefinitions;
}

export function getPreference(name: PreferenceName): string {
  const definition = preferenceDefinitions[name];
  const current = root.getAttribute(definition.attribute);
  return definition.values.find((value) => value === current) ?? definition.fallback;
}

/** The look: `light` or `dark`. */
export function getTheme(): Theme {
  return root.getAttribute(THEME_ATTRIBUTE) === "dark" ? "dark" : "light";
}

/** The setting: `system`, `light` or `dark`. */
export function getThemeSetting(): ThemeSetting {
  return themeFromCookie(root.getAttribute(THEME_SETTING_ATTRIBUTE));
}

function cookieDomain(): string {
  const host = location.hostname;
  const shared = host === "paulbu.com" || host.endsWith(THEME_COOKIE_DOMAIN);
  return shared ? `; domain=${THEME_COOKIE_DOMAIN}` : "";
}

/** `system` removes the cookie (it is the absence of a choice), the others store it. */
function themeCookie(setting: ThemeSetting): string {
  const attributes = `path=/; samesite=lax${cookieDomain()}`;
  if (setting === "system") return `${THEME_COOKIE}=; max-age=0; ${attributes}`;
  return `${THEME_COOKIE}=${setting}; max-age=${THEME_COOKIE_MAX_AGE}; ${attributes}`;
}

const systemDark = matchMedia("(prefers-color-scheme: dark)");

function applyTheme(setting: ThemeSetting): void {
  root.setAttribute(THEME_SETTING_ATTRIBUTE, setting);
  root.setAttribute(THEME_ATTRIBUTE, resolveTheme(setting, systemDark.matches));
}

export function setTheme(setting: ThemeSetting): void {
  applyTheme(setting);
  document.cookie = themeCookie(setting);
  syncControls();
}

/** With System selected the look follows the device live (the evening switch to dark, say). */
systemDark.addEventListener("change", () => {
  if (getThemeSetting() !== "system") return;
  applyTheme("system");
  syncControls();
});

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
  document.dispatchEvent(new CustomEvent(PREFERENCE_EVENT, { detail: { name } }));
  if (name === "gridScale" || name === "gridGap" || name === "rail") updateImageSizes();
  if (name === "infoPanel") updatePhotoSizes();
}

/**
 * Photo page: `sizes` of the main image for the current info state. The static markup assumes
 * the panel is closed (the larger size), so a size only ever shrinks while the image is still
 * loading; once it is loaded, opening the panel keeps it rather than fetching a smaller file.
 */
export function updatePhotoSizes(): void {
  const open = getPreference("infoPanel") === "open";
  for (const source of document.querySelectorAll<HTMLSourceElement>(
    "source[data-photo-sizes]",
  )) {
    const ratio = Number(source.dataset["photoSizes"]);
    if (!Number.isFinite(ratio) || ratio <= 0) continue;
    const image = document.querySelector<HTMLImageElement>("img[data-photo-image]");
    if (open && image?.complete) continue;
    source.sizes = photoSizes(ratio, open);
  }
}

/** Timeline images only: `sizes` depends on the grid scale. */
function updateImageSizes(): void {
  const scale = getPreference("gridScale");
  if (!isGridScale(scale)) return;
  const rail = getPreference("rail") === "compact" ? "compact" : "full";
  for (const image of document.querySelectorAll<HTMLImageElement>(".tl-item img")) {
    const ratio =
      Number(image.getAttribute("width")) / Number(image.getAttribute("height"));
    if (Number.isFinite(ratio) && ratio > 0)
      image.sizes = sizesFor(scale, ratio, parseGapIndex(getPreference("gridGap")), rail);
  }
}

/**
 * The segmented controls upgrade only when the settings panel is first opened, so the chosen
 * segment is also their initial value (`default-value`), not only the current one (`value`).
 */
function setSegment(control: Element, value: string): void {
  if (control.getAttribute("default-value") !== value) {
    control.setAttribute("default-value", value);
  }
  if (control.getAttribute("value") !== value) control.setAttribute("value", value);
}

function syncControls(): void {
  for (const button of document.querySelectorAll<HTMLButtonElement>(
    "[data-pref-toggle]",
  )) {
    const name = button.dataset["prefToggle"];
    if (!isToggleName(name)) continue;
    button.setAttribute("aria-pressed", String(getPreference(name) === TOGGLES[name].on));
  }
  for (const input of document.querySelectorAll<HTMLInputElement>(
    "input[data-pref-switch]",
  )) {
    const name = input.dataset["prefSwitch"];
    if (!isToggleName(name)) continue;
    input.checked = getPreference(name) === TOGGLES[name].on;
  }
  const theme = getThemeSetting();
  for (const control of document.querySelectorAll(
    "ui-segmented-control[data-theme-control]",
  )) {
    setSegment(control, theme);
  }
  const gap = getPreference("gridGap");
  for (const input of document.querySelectorAll<HTMLInputElement>(
    "input[data-pref-range]",
  )) {
    if (input.value !== gap) input.value = gap;
    input.setAttribute(
      "aria-valuetext",
      fill(en.controls.spacingValue, { value: String(gapBase(parseGapIndex(gap))) }),
    );
  }
  for (const control of document.querySelectorAll("ui-segmented-control[data-pref]")) {
    const name = control.getAttribute("data-pref");
    if (isPreferenceName(name)) setSegment(control, getPreference(name));
  }
}

function bindControls(): void {
  for (const button of document.querySelectorAll<HTMLButtonElement>(
    "[data-pref-toggle]",
  )) {
    const name = button.dataset["prefToggle"];
    if (!isToggleName(name)) continue;
    button.addEventListener("click", () => {
      const { on, off } = TOGGLES[name];
      setPreference(name, getPreference(name) === on ? off : on);
    });
  }
  for (const input of document.querySelectorAll<HTMLInputElement>(
    "input[data-pref-switch]",
  )) {
    const name = input.dataset["prefSwitch"];
    if (!isToggleName(name)) continue;
    input.addEventListener("change", () => {
      const { on, off } = TOGGLES[name];
      setPreference(name, input.checked ? on : off);
    });
  }
  for (const control of document.querySelectorAll(
    "ui-segmented-control[data-theme-control]",
  )) {
    control.addEventListener("valuechange", (event) => {
      if (!(event instanceof CustomEvent)) return;
      const value: unknown = event.detail?.value;
      if (typeof value === "string") setTheme(themeFromCookie(value));
    });
  }
  for (const input of document.querySelectorAll<HTMLInputElement>(
    "input[data-pref-range]",
  )) {
    const name = input.dataset["prefRange"];
    if (!isPreferenceName(name)) continue;
    // `input` fires while dragging, so the grid follows live.
    input.addEventListener("input", () => setPreference(name, input.value));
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
updatePhotoSizes();
window.addEventListener("storage", followOtherTabs);
window.addEventListener("pageshow", (event) => {
  if (event.persisted) syncControls();
});

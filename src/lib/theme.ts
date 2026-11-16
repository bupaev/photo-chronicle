/**
 * Theme: three settings, two looks. `system` follows `prefers-color-scheme` (live) and is stored
 * as the absence of the `color-scheme` cookie that paulbu.com shares; `light` and `dark` are
 * stored in that cookie. `<html data-color-scheme>` always holds the look (`light` or `dark`)
 * and `<html data-theme-setting>` the setting.
 */
export type ThemeSetting = "system" | "light" | "dark";
export type Theme = "light" | "dark";

export const THEME_SETTINGS: readonly ThemeSetting[] = ["system", "light", "dark"];

/** The setting stored in a cookie value; anything but `light` and `dark` means `system`. */
export function themeFromCookie(value: string | null | undefined): ThemeSetting {
  return value === "light" || value === "dark" ? value : "system";
}

/** The look for a setting. */
export function resolveTheme(setting: ThemeSetting, prefersDark: boolean): Theme {
  if (setting === "system") return prefersDark ? "dark" : "light";
  return setting;
}

/** What the toggle selects next: System, then Light, then Dark, then System again. */
export function nextTheme(current: ThemeSetting): ThemeSetting {
  const index = THEME_SETTINGS.indexOf(current);
  return THEME_SETTINGS[(index + 1) % THEME_SETTINGS.length] ?? "system";
}

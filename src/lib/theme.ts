import { THEME_COOKIE, THEME_COOKIE_DOMAIN, THEME_COOKIE_MAX_AGE } from "@/lib/preferences-config";

/**
 * Theme: three settings, two looks. `system` follows `prefers-color-scheme` (live) and is stored
 * as the absence of the `color-scheme` cookie that paulbu.com shares; `light` and `dark` are
 * stored in that cookie. `<html data-color-scheme>` always holds the look (`light` or `dark`)
 * and `<html data-theme-setting>` the setting.
 */
export type ThemeSetting = "system" | "light" | "dark";
type Theme = "light" | "dark";

/** The setting stored in a cookie value; anything but `light` and `dark` means `system`. */
export function themeFromCookie(value: string | null | undefined): ThemeSetting {
  return value === "light" || value === "dark" ? value : "system";
}

/** The setting stored in a `document.cookie` string. */
export function themeFromCookieHeader(header: string): ThemeSetting {
  const match = new RegExp(`(?:^|; )${THEME_COOKIE}=([^;]*)`).exec(header);
  return themeFromCookie(match?.[1]);
}

/** The look for a setting. */
export function resolveTheme(setting: ThemeSetting, prefersDark: boolean): Theme {
  if (setting === "system") return prefersDark ? "dark" : "light";
  return setting;
}

/**
 * The `Set-Cookie`-style string for a setting: `system` removes the cookie (it is the absence of a
 * choice), the others store it. The cookie is shared with paulbu.com on its domain only.
 */
export function themeCookie(setting: ThemeSetting, hostname: string): string {
  const shared = hostname === "paulbu.com" || hostname.endsWith(THEME_COOKIE_DOMAIN);
  const attributes = `path=/; samesite=lax${shared ? `; domain=${THEME_COOKIE_DOMAIN}` : ""}`;
  if (setting === "system") return `${THEME_COOKIE}=; max-age=0; ${attributes}`;
  return `${THEME_COOKIE}=${setting}; max-age=${THEME_COOKIE_MAX_AGE}; ${attributes}`;
}

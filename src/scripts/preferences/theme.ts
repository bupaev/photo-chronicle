import { THEME_ATTRIBUTE, THEME_SETTING_ATTRIBUTE } from "@/lib/preferences-config";
import { resolveTheme, themeCookie, themeFromCookie, themeFromCookieHeader, type ThemeSetting } from "@/lib/theme";
import type { PreferenceView } from "./store";

/**
 * The theme: three settings, two looks (`lib/theme.ts`). The setting and the resulting look are
 * attributes on `<html>`; Light and Dark are kept in the cookie shared with paulbu.com, System is
 * the absence of it and follows the device live.
 */

export type Theme = {
  get(): ThemeSetting;
  set(setting: ThemeSetting): void;
  /** The device's colour scheme changed: with System selected the look follows. */
  systemChanged(): void;
  /** Re-reads the cookie and the device (the page came back from the back/forward cache). */
  resync(): void;
  subscribe(listener: () => void): () => void;
};

export function createTheme(deps: {
  view: PreferenceView;
  writeCookie(cookie: string): void;
  /** The `document.cookie` string. */
  readCookie(): string;
  hostname: string;
  prefersDark(): boolean;
}): Theme {
  const listeners = new Set<() => void>();
  const notify = (): void => {
    for (const listener of listeners) listener();
  };
  const get = (): ThemeSetting => themeFromCookie(deps.view.read(THEME_SETTING_ATTRIBUTE));

  function apply(setting: ThemeSetting): void {
    deps.view.write(THEME_SETTING_ATTRIBUTE, setting);
    deps.view.write(THEME_ATTRIBUTE, resolveTheme(setting, deps.prefersDark()));
  }

  return {
    get,
    set(setting) {
      apply(setting);
      deps.writeCookie(themeCookie(setting, deps.hostname));
      notify();
    },
    resync() {
      const setting = themeFromCookieHeader(deps.readCookie());
      const look = resolveTheme(setting, deps.prefersDark());
      const changed =
        setting !== get() || look !== deps.view.read(THEME_ATTRIBUTE);
      apply(setting);
      if (changed) notify();
    },
    systemChanged() {
      if (get() !== "system") return;
      apply("system");
      notify();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

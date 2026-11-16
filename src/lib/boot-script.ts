import {
  preferenceDefinitions,
  THEME_ATTRIBUTE,
  THEME_COOKIE,
  THEME_SETTING_ATTRIBUTE,
} from "@/lib/preferences-config";

/**
 * Source of the inline head script that restores the view state on `<html>` before first
 * paint. It is plain ES5-style JavaScript because it is inlined without processing; the
 * constants come from `preferences-config.ts` so that it cannot drift from the runtime module.
 */
export function bootScript(): string {
  const config = JSON.stringify({
    preferences: Object.values(preferenceDefinitions),
    themeCookie: THEME_COOKIE,
    themeAttribute: THEME_ATTRIBUTE,
    themeSettingAttribute: THEME_SETTING_ATTRIBUTE,
  });
  return `(function (config) {
  var root = document.documentElement;
  config.preferences.forEach(function (pref) {
    var value = pref.fallback;
    try {
      var stored = localStorage.getItem(pref.storageKey);
      if (stored !== null && pref.values.indexOf(stored) !== -1) value = stored;
    } catch (error) {}
    root.setAttribute(pref.attribute, value);
  });
  var match = document.cookie.match(
    new RegExp("(?:^|; )" + config.themeCookie + "=([^;]*)")
  );
  var setting = match ? match[1] : "system";
  if (setting !== "light" && setting !== "dark") setting = "system";
  var theme = setting;
  if (setting === "system") {
    theme = window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  }
  root.setAttribute(config.themeAttribute, theme);
  root.setAttribute(config.themeSettingAttribute, setting);
})(${config});`;
}

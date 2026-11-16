import {
  preferenceDefinitions,
  THEME_ATTRIBUTE,
  THEME_COOKIE,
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
  var theme = match ? match[1] : undefined;
  if (theme !== "light" && theme !== "dark") {
    theme = window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  }
  root.setAttribute(config.themeAttribute, theme);
})(${config});`;
}

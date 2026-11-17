import type { PreferenceName } from "@/lib/preferences-config";
import type { ThemeSetting } from "@/lib/theme";
import {
  createPreferenceStore,
  type PreferenceStore,
  type PreferenceValues,
  type PreferenceView,
} from "./store";
import { onPageRestore } from "@/scripts/page-lifecycle";
import { createTheme, type Theme } from "./theme";

/**
 * The view preferences of the page: the store and the theme on `<html>`, with the controls bound to
 * them by `initPreferences()` (called once, from the shell entry). Nothing happens at import. The
 * controls are bound by `bind.ts`, by whoever shows them (the settings overlay, the photo page).
 */

type Instances = { store: PreferenceStore; theme: Theme };
let instances: Instances | undefined;

const wrappers = new Map<PreferenceName, (apply: () => void) => void>();

/**
 * Runs the changes the visitor makes to a preference through `wrapper` (which must call `apply`),
 * so that a page can animate them, for example with a view transition.
 */
export function wrapPreferenceChange(
  name: PreferenceName,
  wrapper: (apply: () => void) => void,
): void {
  wrappers.set(name, wrapper);
}

const view: PreferenceView = {
  read: (attribute) => document.documentElement.getAttribute(attribute),
  write: (attribute, value) => document.documentElement.setAttribute(attribute, value),
};

/** The store and the theme of this page, created on first use. */
export function preferenceInstances(): Instances {
  instances ??= {
    store: createPreferenceStore({
      view,
      around: (name, apply) => {
        const wrapper = wrappers.get(name);
        if (wrapper) wrapper(apply);
        else apply();
      },
      storage: {
        write: (key, value) => localStorage.setItem(key, value),
        read: (key) => localStorage.getItem(key),
      },
    }),
    theme: createTheme({
      view,
      writeCookie: (cookie) => {
        document.cookie = cookie;
      },
      readCookie: () => document.cookie,
      hostname: location.hostname,
      prefersDark: () => matchMedia("(prefers-color-scheme: dark)").matches,
    }),
  };
  return instances;
}

export function getPreference<N extends PreferenceName>(name: N): PreferenceValues[N] {
  return preferenceInstances().store.get(name);
}

export function setPreference<N extends PreferenceName>(
  name: N,
  value: PreferenceValues[N],
): void {
  preferenceInstances().store.set(name, value);
}

/** For text from a command or a control: ignored when it is not a value of the preference. */
export function setPreferenceFromText(name: PreferenceName, text: string): void {
  preferenceInstances().store.setFromText(name, text);
}

export function subscribePreference<N extends PreferenceName>(
  name: N,
  listener: (value: PreferenceValues[N]) => void,
): () => void {
  return preferenceInstances().store.subscribe(name, listener);
}

/** The setting: `system`, `light` or `dark`. */
export function getThemeSetting(): ThemeSetting {
  return preferenceInstances().theme.get();
}

export function setTheme(setting: ThemeSetting): void {
  preferenceInstances().theme.set(setting);
}

export function initPreferences(): void {
  const { store, theme } = preferenceInstances();
  // With System selected the look follows the device live (the evening switch to dark, say).
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
    theme.systemChanged();
  });
  window.addEventListener("storage", (event) => store.followStorage(event.key, event.newValue));
  // A page restored from the back/forward cache missed every change made on pages after it.
  onPageRestore(() => {
    store.resync();
    theme.resync();
  });
}


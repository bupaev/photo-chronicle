import {
  PREFERENCE_NAMES,
  preferenceDefinitions,
  type PreferenceName,
  type PreferenceValue,
} from "@/lib/preferences-config";

/**
 * The typed preference store. The attributes on `<html>` (restored by the boot script before first
 * paint) are the state; the store validates what goes in and out, persists to storage (which can
 * be blocked, as in private mode), tells subscribers and follows changes made in other tabs. The
 * page and the storage are injected, so it runs in tests without a browser.
 */

export type PreferenceView = {
  read(attribute: string): string | null;
  write(attribute: string, value: string): void;
};

type PreferenceStorage = {
  /** May throw (blocked storage). */
  write(key: string, value: string): void;
  /** May throw (blocked storage). */
  read(key: string): string | null;
};

export type PreferenceValues = { [N in PreferenceName]: PreferenceValue<N> };
type Listener<N extends PreferenceName> = (value: PreferenceValues[N]) => void;

export type PreferenceStore = {
  get<N extends PreferenceName>(name: N): PreferenceValues[N];
  set<N extends PreferenceName>(name: N, value: PreferenceValues[N]): void;
  /** For text from a control or a command: ignored when it is not one of the preference's values. */
  setFromText<N extends PreferenceName>(name: N, text: string): boolean;
  /** For two-state preferences (`on` in the definition): on or off. */
  isOn(name: PreferenceName): boolean;
  setOn(name: PreferenceName, on: boolean): void;
  subscribe<N extends PreferenceName>(name: N, listener: Listener<N>): () => void;
  /** Another tab wrote `key` to storage: follow it (a `storage` event). */
  followStorage(key: string | null, value: string | null): void;
  /**
   * Re-reads every preference from storage and re-applies it, announcing the ones that changed.
   * For a page restored from the back/forward cache: a change made on a later page raised no
   * `storage` event in this document. Blocked storage keeps what the page has.
   */
  resync(): void;
};

/**
 * TypeScript cannot follow a generic key through the `as const` definitions, so the two casts of
 * the store are here: a text that is one of the preference's values is a `PreferenceValues[N]`.
 */
function valueOf<N extends PreferenceName>(name: N, raw: unknown): PreferenceValues[N] | undefined {
  const found = preferenceDefinitions[name].values.find((value) => value === raw);
  return found === undefined ? undefined : (found as PreferenceValues[N]);
}

function fallbackOf<N extends PreferenceName>(name: N): PreferenceValues[N] {
  return preferenceDefinitions[name].fallback as PreferenceValues[N];
}

export function createPreferenceStore(deps: {
  view: PreferenceView;
  storage: PreferenceStorage;
  /**
   * Lets a page run a change of its own making (`set`, a control, a command) inside something else,
   * such as a view transition: it must call `apply` once, now or soon. Changes that follow other
   * tabs or the back/forward cache are applied directly.
   */
  around?: (name: PreferenceName, apply: () => void) => void;
}): PreferenceStore {
  const listeners = new Map<PreferenceName, Set<() => void>>();

  function get<N extends PreferenceName>(name: N): PreferenceValues[N] {
    const raw = deps.view.read(preferenceDefinitions[name].attribute);
    return valueOf(name, raw) ?? fallbackOf(name);
  }

  function notify<N extends PreferenceName>(name: N): void {
    for (const listener of listeners.get(name) ?? []) listener();
  }

  function apply<N extends PreferenceName>(name: N, value: PreferenceValues[N], persist: boolean): void {
    const definition = preferenceDefinitions[name];
    deps.view.write(definition.attribute, value);
    if (persist) {
      try {
        deps.storage.write(definition.storageKey, value);
      } catch {
        // Storage can be blocked; the choice then lasts until the page is closed.
      }
    }
    notify(name);
  }

  function set<N extends PreferenceName>(name: N, value: PreferenceValues[N]): void {
    const run = (): void => apply(name, value, true);
    if (deps.around) deps.around(name, run);
    else run();
  }

  function setFromText<N extends PreferenceName>(name: N, text: string): boolean {
    const value = valueOf(name, text);
    if (value === undefined) return false;
    set(name, value);
    return true;
  }

  function onValue(name: PreferenceName): string | undefined {
    const definition = preferenceDefinitions[name];
    return "on" in definition ? definition.on : undefined;
  }

  return {
    get,
    set,
    setFromText,
    isOn: (name) => {
      const on = onValue(name);
      return on !== undefined && get(name) === on;
    },
    setOn: (name, on) => {
      const definition = preferenceDefinitions[name];
      const onText = onValue(name);
      if (onText === undefined) return;
      const target = on ? onText : definition.values.find((value) => value !== onText);
      if (target !== undefined) setFromText(name, target);
    },
    subscribe: (name, listener) => {
      const entries = listeners.get(name) ?? new Set();
      const call = (): void => listener(get(name));
      entries.add(call);
      listeners.set(name, entries);
      return () => {
        entries.delete(call);
      };
    },
    resync: () => {
      for (const name of PREFERENCE_NAMES) {
        let stored: string | null;
        try {
          stored = deps.storage.read(preferenceDefinitions[name].storageKey);
        } catch {
          continue;
        }
        // As the boot script does: what is stored if valid, else the default.
        const next = valueOf(name, stored) ?? fallbackOf(name);
        if (next !== get(name)) apply(name, next, false);
      }
    },
    followStorage: (key, value) => {
      for (const name of PREFERENCE_NAMES) {
        if (key !== preferenceDefinitions[name].storageKey || value === null) continue;
        const next = valueOf(name, value);
        if (next !== undefined) apply(name, next, false);
      }
    },
  };
}
